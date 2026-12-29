import type { BrowserContext, Page } from '@playwright/test';
import { expect, open, openPopup, test } from './fixtures';

const TEXT = 'The harbour was quiet that morning, and nobody saw the small boat leave.';
const drawn = (site: Page) => site.evaluate(() => CSS.highlights.get('ineedaname')?.size ?? 0);
const bar = (site: Page) => site.getByRole('button', { name: 'Highlight', exact: true });

async function visit(context: BrowserContext, address: string): Promise<Page> {
  const site = await context.newPage();
  await site.goto(address);
  return site;
}

test('a site is turned off and on in the popup, in every tab, and keeps its highlights', async ({ context }) => {
  await context.route(/^https:\/\/((mail|www)\.)?(not)?example\.com\//, (route) => route.fulfill({ contentType: 'text/html', body: `<title>T</title><p>${TEXT}</p>` }));
  const { site: first, popup } = await openPopup(context, 'https://example.com/a');
  await first.bringToFront();
  await first.locator('p').click({ clickCount: 3 });
  await bar(first).click();
  await expect.poll(() => drawn(first)).toBe(1);
  const second = await visit(context, 'https://www.example.com/a');
  await expect.poll(() => drawn(second)).toBe(1);
  await expect(second.getByRole('button', { name: /1 highlight/ })).toBeVisible();

  const box = popup.getByRole('checkbox', { name: 'Highlighting on example.com' });
  await expect(box).toBeChecked();
  await box.focus();
  await popup.keyboard.press('Space');
  await expect(box).not.toBeChecked();
  for (const site of [first, second]) {
    await expect.poll(() => drawn(site)).toBe(0);
    await expect(site.getByRole('button', { name: /1 highlight/ })).toHaveCount(0);
  }
  await first.bringToFront();
  await first.locator('p').click({ clickCount: 3 });
  await first.evaluate(() => new Promise((done) => setTimeout(done, 100)));
  await expect(bar(first)).toHaveCount(0);
  await first.reload();
  await expect(first.locator('ineedaname-highlights')).toHaveCount(0);

  // Below the site too, but not one that only looks like it. Saving still works.
  const below = (await openPopup(context, 'https://mail.example.com/x')).popup;
  await expect(below.getByRole('checkbox', { name: 'Highlighting on example.com' })).not.toBeChecked();
  await below.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(below.getByRole('status')).toContainText('Saved.');
  const similar = (await openPopup(context, 'https://notexample.com/x')).popup;
  await expect(similar.getByRole('checkbox', { name: 'Highlighting on notexample.com' })).toBeChecked();

  const options = await open(context, 'options.html');
  await expect(options.getByRole('listitem').filter({ hasText: 'example.com' })).toBeVisible();
  await below.getByRole('checkbox').check();
  await expect(options.getByRole('button', { name: 'Remove example.com' })).toHaveCount(0);
  for (const site of [first, second]) await expect.poll(() => drawn(site)).toBe(1);
});

test('the popup turns off the site that it names', async ({ context }) => {
  await context.route('https://mail.example.com/**', (route) => route.fulfill({ contentType: 'text/html', body: `<title>T</title><p>${TEXT}</p>` }));
  const options = await open(context, 'options.html');
  await options.getByLabel('Site to turn off').fill('example.com');
  await options.keyboard.press('Enter');
  const entries = options.getByRole('list', { name: 'Sites where highlighting is off' }).getByRole('listitem');
  await expect(entries).toHaveCount(1);
  const { popup } = await openPopup(context, 'https://mail.example.com/x');
  const box = popup.getByRole('checkbox', { name: 'Highlighting on example.com' });
  await box.check();
  await expect(entries).toHaveCount(0);
  await expect(box).toBeEnabled();
  await box.uncheck();
  await expect(options.getByRole('button', { name: /^Remove / })).toHaveAccessibleName('Remove example.com');
});

test('blocked sites are managed on the settings page by keyboard', async ({ context }) => {
  const options = await open(context, 'options.html');
  const input = options.getByLabel('Site to turn off');
  await input.focus();
  await options.keyboard.type('https://www.example.com/account?id=1');
  await options.keyboard.press('Enter');
  const entry = options.getByRole('button', { name: 'Remove example.com' });
  await expect(entry).toBeVisible();
  await expect(input).toBeFocused();
  await expect(input).toHaveValue('');
  await options.keyboard.type('not a site');
  await options.keyboard.press('Enter');
  await expect(options.getByText('That is not a site.', { exact: false })).toBeVisible();
  await expect(options.getByRole('list', { name: 'Sites where highlighting is off' }).getByRole('listitem')).toHaveCount(1);
  await options.reload();
  await entry.focus();
  await options.keyboard.press('Enter');
  await expect(entry).toHaveCount(0);
  await expect(input).toBeFocused();
});
