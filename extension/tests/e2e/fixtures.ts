import { test as base, chromium, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { writeBackup } from '../../src/backup/format';
import type { Snapshot } from '../../src/store/types';

export const BUILD = path.resolve(import.meta.dirname, '../../.output/chrome-mv3');
/** Fixed by the public key in wxt.config.ts. If this changes, existing libraries are left behind. */
export const EXTENSION_ID = 'kobigbhkonbkhfjnnejndncnanaclofc';
export const url = (page: string) => `chrome-extension://${EXTENSION_ID}/${page}`;

export interface Profile {
  dir: string;
  downloads: string;
}

/** A new, empty browser profile that saves downloads to its own folder. */
export function newProfile(): Profile {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ineedaname-e2e-'));
  const downloads = path.join(dir, 'downloads');
  fs.mkdirSync(downloads);
  fs.mkdirSync(path.join(dir, 'Default'));
  fs.writeFileSync(
    path.join(dir, 'Default', 'Preferences'),
    JSON.stringify({ download: { default_directory: downloads, prompt_for_download: false } }),
  );
  return { dir, downloads };
}

export async function launch(profile: Profile, build = BUILD): Promise<BrowserContext> {
  const context = await chromium.launchPersistentContext(profile.dir, {
    channel: 'chromium',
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
  const file = Buffer.from(await (await writeBackup(data, Date.now())).arrayBuffer());
  await options.getByLabel('Backup file to restore').setInputFiles({ name: 'b.jsonl.gz', mimeType: 'application/gzip', buffer: file });
  await options.getByRole('button', { name: 'Restore', exact: true }).click();
  await expect(options.getByText(/^Restored /)).toBeVisible({ timeout: 40_000 });
  return options;
}

export function backupFiles(profile: Profile): string[] {
  const folder = path.join(profile.downloads, 'ineedaname-backups');
  return fs.existsSync(folder) ? fs.readdirSync(folder).sort().map((f) => path.join(folder, f)) : [];
}
