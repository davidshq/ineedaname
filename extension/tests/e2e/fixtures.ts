import { test as base, chromium, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { writeBackup } from '../../src/backup/format';
import type { Snapshot } from '../../src/store/types';

/** A folder of its own, as the user's browser may load the extension from .output/chrome-mv3. */
export const BUILD = path.resolve(import.meta.dirname, '../../.output/chrome-mv3-e2e');
/** Fixed by the public key in wxt.config.ts. If this changes, existing libraries are left behind. */
export const EXTENSION_ID = 'kobigbhkonbkhfjnnejndncnanaclofc';
export const url = (page: string) => `chrome-extension://${EXTENSION_ID}/${page}`;

export interface Profile {
  dir: string;
  downloads: string;
}

/** A new, empty browser profile. */
export function newProfile(): Profile {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ineedaname-e2e-'));
  return { dir, downloads: path.join(dir, 'downloads') };
}

/** Without this, Chrome saves to the real download folder of whoever runs the tests. */
function keepDownloadsInside({ dir, downloads }: Profile) {
  fs.mkdirSync(downloads, { recursive: true });
  const file = path.join(dir, 'Default', 'Preferences');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const known = fs.existsSync(file) ? (JSON.parse(fs.readFileSync(file, 'utf8')) as { download?: object }) : {};
  const download = { ...known.download, default_directory: downloads, prompt_for_download: false };
  fs.writeFileSync(file, JSON.stringify({ ...known, download }));
}

export async function launch(profile: Profile, build = BUILD): Promise<BrowserContext> {
  keepDownloadsInside(profile);
  const context = await chromium.launchPersistentContext(profile.dir, {
    // Set by `npm run e2e:edge`. Playwright refuses names it does not know.
    channel: process.env.E2E_BROWSER ?? 'chromium',
    headless: true,
    args: [`--disable-extensions-except=${build}`, `--load-extension=${build}`],
  });
  // Made-up sites, so tests never touch the network.
  await context.route('http*://**/*', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<title>A made-up page</title><h1>Made up</h1>' }),
  );
  // Playwright redirects downloads to its own folder. Let Chrome handle them as it would for a user.
  const page = context.pages()[0] ?? (await context.newPage());
  const cdp = await context.newCDPSession(page);
  await cdp.send('Browser.setDownloadBehavior', { behavior: 'default' });
  return context;
}

export const test = base.extend<{ profile: Profile; context: BrowserContext }>({
  // eslint-disable-next-line no-empty-pattern
  profile: async ({}, use) => {
    const profile = newProfile();
    await use(profile);
    fs.rmSync(profile.dir, { recursive: true, force: true });
  },
  context: async ({ profile }, use) => {
    const context = await launch(profile);
    await use(context);
    await context.close();
  },
});
export const expect = test.expect;

export async function open(context: BrowserContext, page: string): Promise<Page> {
  const tab = await context.newPage();
  await tab.goto(url(page));
  return tab;
}

/** Runs code in an extension page, where chrome.* is available. */
async function inExtension<T>(context: BrowserContext, fn: (arg: string) => Promise<T>, arg: string): Promise<T> {
  const page = await open(context, 'offscreen.html');
  try {
    return await page.evaluate(fn, arg);
  } finally {
    await page.close();
  }
}

export function tabIdFor(context: BrowserContext, address: string): Promise<number> {
  return inExtension(context, async (wanted) => {
    const tab = (await chrome.tabs.query({})).find((t) => t.url === wanted);
    if (tab?.id === undefined) throw new Error(`No tab shows ${wanted}`);
    return tab.id;
  }, address);
}

/** The toolbar icon's title for the tab showing an address. */
export function iconTitle(context: BrowserContext, address: string): Promise<string> {
  return inExtension(context, async (wanted) => {
    const tab = (await chrome.tabs.query({})).find((t) => t.url === wanted);
    return chrome.action.getTitle({ tabId: tab?.id });
  }, address);
}

/** Visits an address, then opens the popup for that tab, as a page of its own. */
export async function openPopup(context: BrowserContext, address: string): Promise<{ site: Page; popup: Page }> {
  const site = await context.newPage();
  await site.goto(address);
  const popup = await open(context, `popup.html?tabId=${await tabIdFor(context, site.url())}`);
  return { site, popup };
}

export async function savePage(context: BrowserContext, address: string, fill?: (popup: Page) => Promise<void>): Promise<Page> {
  const { site, popup } = await openPopup(context, address);
  await fill?.(popup);
  await popup.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(popup.getByRole('status')).toContainText('Saved.');
  await popup.close();
  return site;
}

/** Fills the library through Restore, the way a user would. */
export async function restore(context: BrowserContext, data: Snapshot): Promise<Page> {
  const options = await open(context, 'options.html');
  // A file on disk, as Playwright takes no more than 50 MB from memory.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ineedaname-restore-'));
  try {
    const file = path.join(dir, 'b.jsonl.gz');
    fs.writeFileSync(file, Buffer.from(await (await writeBackup(data, Date.now())).arrayBuffer()));
    await options.getByLabel('Backup file to restore').setInputFiles(file);
    // Checking a full-size file takes several seconds.
    await options.getByRole('button', { name: 'Restore', exact: true }).click({ timeout: 40_000 });
    await expect(options.getByText(/^Restored /)).toBeVisible({ timeout: 80_000 });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  return options;
}

/** Makes the page wait before reading any chosen file, until the returned function is called. */
export async function holdFiles(page: Page): Promise<() => Promise<void>> {
  await page.evaluate(() => {
    const released = new Promise((done) => addEventListener('release-files', done, { once: true }));
    const { text, arrayBuffer } = Blob.prototype;
    Blob.prototype.text = async function () { await released; return text.call(this); };
    Blob.prototype.arrayBuffer = async function () { await released; return arrayBuffer.call(this); };
  });
  return () => page.evaluate(() => { dispatchEvent(new Event('release-files')); });
}

/** Makes every read of one table wait, as a long import does, until the returned function is called. */
export async function holdReads(context: BrowserContext, table: 'annotations' | 'collections'): Promise<() => Promise<void>> {
  const other = await open(context, 'offscreen.html');
  await other.evaluate(async (table) => {
    const request = indexedDB.open('library');
    await new Promise((done, fail) => { request.onsuccess = done; request.onerror = fail; });
    const store = request.result.transaction(table, 'readwrite').objectStore(table);
    let released = false;
    addEventListener('release', () => { released = true; });
    // A transaction stays open for as long as it is asked for something.
    await new Promise<void>((started) => {
      const again = () => {
        started();
        if (released) request.result.close();
        else store.count('none').onsuccess = again;
      };
      store.count('none').onsuccess = again;
    });
  }, table);
  return () => other.evaluate(() => { dispatchEvent(new Event('release')); });
}

export function backupFiles(profile: Profile): string[] {
  const folder = path.join(profile.downloads, 'ineedaname-backups');
  return fs.existsSync(folder) ? fs.readdirSync(folder).sort().map((f) => path.join(folder, f)) : [];
}
