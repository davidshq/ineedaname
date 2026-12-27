/** The limits in the library-browsing and library-backup specs, at 60,000 pages and 264,000 highlights. */
import type { BrowserContext, Page } from '@playwright/test';
import { makeFullLibrary } from '../support/generate';
import { backupFiles, expect, launch, open, restore, test, url } from './fixtures';

const items = (page: Page) => page.getByRole('listbox', { name: 'Saved items' }).getByRole('option');

/** Opens the library page, and gives the time until its first items were there. */
async function openLibrary(context: BrowserContext): Promise<{ page: Page; opened: number }> {
  const page = await context.newPage();
  await page.addInitScript(() => {
    new MutationObserver((_m, me) => {
      if (!document.querySelector('[role=option]')) return;
      me.disconnect();
      document.documentElement.dataset.opened = String(Math.round(performance.now()));
    }).observe(document, { childList: true, subtree: true });
  });
  await page.goto(url('library.html'));
  await expect(items(page).first()).toBeVisible();
  return { page, opened: Number(await page.locator('html').getAttribute('data-opened')) };
}

/** The slowest of several searches: of common and rare words, in pages and in highlights. */
const slowestSearch = (page: Page) =>
  page.getByRole('searchbox', { name: 'Search your library' }).evaluate((input: HTMLInputElement) =>
    Math.max(...['h', 'ha', 'harbor', 'harbor tag-12', 'quote13499', 'ba ce', 'nothing-has-this', ''].map((text) => {
      input.value = text;
      const start = performance.now();
      input.dispatchEvent(new Event('input'));
      document.body.getBoundingClientRect();
      return Math.round(performance.now() - start);
    })));

test('a full-size library opens and searches quickly, also while it is backed up', async ({ context, profile }) => {
  test.setTimeout(180_000);
  const saved = () => backupFiles(profile).filter((f) => f.endsWith('.gz')).length;
  const data = makeFullLibrary();
  // Off until the restart, so that the backup is made then and not before.
  const options = await restore(context, { ...data, settings: { ...data.settings, autoBackup: false } });
  const automatic = (page: Page) => page.getByRole('checkbox', { name: 'Back up once a day when something has changed' });
  await automatic(options).check();
  // Closing the browser before the setting is stored would lose it, so wait until another page has read it.
  const other = await open(context, 'options.html');
  await expect(async () => {
    await other.reload();
    await expect(automatic(other)).toBeChecked({ timeout: 500 });
  }).toPass();
  await context.close();
  expect(saved()).toBe(0);

  const again = await launch(profile);
  try {
    const { page, opened: atStartup } = await openLibrary(again);
    expect(saved()).toBe(0);
    const searches: number[] = [];
    await expect.poll(async () => {
      searches.push(await slowestSearch(page));
      return saved();
    }, { timeout: 60_000, intervals: [100] }).toBe(1);
    await page.close();

    const opened: number[] = [];
    for (let i = 0; i < 3; i++) {
      const next = await openLibrary(again);
      opened.push(next.opened);
      if (i < 2) await next.page.close();
    }
    const [library] = again.pages().filter((p) => p.url() === url('library.html'));
    if (!library) throw new Error('The library page is gone');
    const search = await slowestSearch(library);

    // Nothing else is done now, as all extension pages share one thread and would add their own pauses.
    await library.evaluate(() => {
      let last = performance.now();
      let longest = 0;
      setInterval(() => {
        const now = performance.now();
        longest = Math.max(longest, now - last);
        last = now;
        document.documentElement.dataset.pause = String(Math.round(longest));
      }, 5);
    });
    await library.getByRole('button', { name: 'Back up now' }).click();
    await expect.poll(saved, { timeout: 60_000 }).toBe(2);
    const pause = Number(await library.locator('html').getAttribute('data-pause'));

    console.log(`opened in ${opened.join(', ')} ms, at startup ${atStartup} ms; slowest search ${search} ms, during a backup ${Math.max(...searches)} ms (${searches.length} rounds); longest pause ${pause} ms`);
    // A measurement that was never made reads as 0, which is under every limit.
    expect(Math.min(atStartup, ...opened)).toBeGreaterThan(0);
    expect(pause).toBeGreaterThan(0);
    expect(atStartup).toBeLessThan(2000);
    expect(opened.sort((a, b) => a - b)[1]).toBeLessThan(2000);
    expect(Math.max(search, ...searches)).toBeLessThan(200);
    expect(searches.length).toBeGreaterThan(3);
    expect(pause).toBeLessThan(100);

    expect(await items(library).count()).toBeLessThan(40);
    await library.getByRole('listbox', { name: 'Saved items' }).press('End');
    await expect(items(library).last()).toHaveAttribute('aria-posinset', '60000');
  } finally {
    await again.close();
  }
});
