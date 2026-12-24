import { expect, iconTitle, launch, open, restore, savePage, test } from './fixtures';
import { makeLibrary } from '../support/generate';

const SAVED = 'Saved in your library';
const NOT_SAVED = 'Save this page';
const PAGE = 'https://example.com/article';

test('follows saves, visits, in-page navigation and deletes', async ({ context }) => {
  const site = await savePage(context, PAGE);
  await expect.poll(() => iconTitle(context, PAGE)).toBe(SAVED);

  await site.evaluate(() => history.pushState({}, '', '/other'));
  await expect.poll(() => iconTitle(context, 'https://example.com/other')).toBe(NOT_SAVED);
  await site.evaluate(() => history.back());
  await expect.poll(() => iconTitle(context, PAGE)).toBe(SAVED);

  const second = await context.newPage();
  await second.goto(`${PAGE}?utm_source=mail`);
  await expect.poll(() => iconTitle(context, `${PAGE}?utm_source=mail`)).toBe(SAVED);

  const library = await open(context, 'library.html');
  await library.getByRole('option', { name: /A made-up page/ }).click();
  await library.getByRole('button', { name: 'Delete', exact: true }).click();
  await library.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect.poll(() => iconTitle(context, PAGE)).toBe(NOT_SAVED);
});

test('updates open tabs after a restore', async ({ context }) => {
  const data = makeLibrary(3);
  const address = data.pages[1]?.url ?? '';
  const site = await context.newPage();
  await site.goto(address);
  await expect.poll(() => iconTitle(context, address)).toBe(NOT_SAVED);
  await restore(context, data);
  await expect.poll(() => iconTitle(context, address)).toBe(SAVED);
});

test('is right again after the browser restarts, and makes no network requests', async ({ profile, context }) => {
  await savePage(context, PAGE);
  await context.close();
  const restarted = await launch(profile);
  const fromExtension: string[] = [];
  restarted.on('request', (r) => { if (r.serviceWorker() && !r.url().startsWith('chrome-extension:')) fromExtension.push(r.url()); });
  const site = await restarted.newPage();
  await site.goto(PAGE);
  await expect.poll(() => iconTitle(restarted, PAGE)).toBe(SAVED);
  expect(fromExtension).toEqual([]);
  await restarted.close();
});
