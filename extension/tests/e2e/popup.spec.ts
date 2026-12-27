import { makeLibrary } from '../support/generate';
import { expect, open, openPopup, restore, savePage, test } from './fixtures';

const PAGE = 'https://example.com/article';

test('saves with details, then shows them when reopened', async ({ context }) => {
  const { site, popup } = await openPopup(context, PAGE);
  await expect(popup.getByLabel('Title')).toHaveValue('A made-up page');
  await expect(popup.getByLabel('URL')).toHaveValue(PAGE);
  await expect(popup.getByLabel('Private')).toBeChecked();
  await popup.getByLabel('Title').fill('My title');
  await popup.getByRole('combobox', { name: 'Tags' }).fill('one, two words,');
  await popup.getByRole('combobox', { name: 'Collections' }).fill('To cook');
  await popup.getByLabel('Description').fill('Why I kept it');
  await popup.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(popup.getByRole('status')).toHaveText('Saved. In your inbox.');
  await popup.close();
  await site.close();

  const again = (await openPopup(context, 'http://www.example.com/article/?utm_source=x#top')).popup;
  await expect(again.getByRole('heading', { name: 'My title' })).toBeVisible();
  await expect(again.getByText(/Saved .* in To cook\. Private\./)).toBeVisible();
  for (const text of ['one', 'two words', 'Why I kept it']) await expect(again.getByText(text, { exact: true })).toBeVisible();
});

test('edits, marks as read and deletes a saved page', async ({ context }) => {
  await savePage(context, PAGE);
  const { popup } = await openPopup(context, `${PAGE}#again`);
  await popup.getByRole('button', { name: 'Edit details' }).click();
  await popup.getByLabel('Title').fill('Changed');
  await popup.getByRole('button', { name: 'Save changes' }).click();
  await expect(popup.getByRole('heading', { name: 'Changed' })).toBeVisible();
  await popup.getByRole('button', { name: 'Mark as read' }).click();
  await expect(popup.getByRole('status')).toHaveText('Read.');
  await popup.getByRole('button', { name: 'Move to inbox' }).click();
  await expect(popup.getByRole('status')).toHaveText('In your inbox.');
  await popup.getByRole('button', { name: 'Delete page' }).click();
  await expect(popup.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await popup.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(popup.getByRole('heading', { name: 'Save this page' })).toBeVisible();
});

test('offers no save for browser pages, and refuses an address that is taken or not on the web', async ({ context }) => {
  await savePage(context, 'https://example.com/first');
  const { popup } = await openPopup(context, 'https://example.com/second');
  const address = popup.getByLabel('URL');
  await address.fill('http://example.com/first/');
  await popup.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(popup.getByText('That address is already in your library.')).toBeVisible();
  await expect(address).toHaveAttribute('aria-invalid', 'true');
  await expect(popup.getByRole('button', { name: 'Open the saved page' })).toBeVisible();
  await popup.getByRole('combobox', { name: 'Collections' }).fill('Never made');
  await address.fill('ftp://example.com');
  await popup.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(popup.getByText("That address can't be saved.", { exact: false })).toBeVisible();
  const library = await open(context, 'library.html');
  await expect(library.getByText('1 item', { exact: true })).toBeVisible();
  await expect(library.getByRole('button', { name: 'Never made' })).toHaveCount(0);

  // The same form still works once the address is right.
  await address.fill('https://example.com/second');
  await popup.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(popup.getByRole('status')).toContainText('Saved.');
  await expect(library.getByRole('button', { name: 'Never made' })).toBeVisible();
});

test('suggests tags by use, quickly, with 5,000 of them, and by keyboard', async ({ context }) => {
  const data = makeLibrary(6000);
  data.pages.forEach((p, i) => (p.tags = [`tag-${i % 5000}`, ...(i < 50 ? ['popular tag'] : [])]));
  await restore(context, data);
  const { popup } = await openPopup(context, PAGE);
  const tags = popup.getByRole('combobox', { name: 'Tags' });
  await tags.fill('t');
  const ms = await tags.evaluate((input: HTMLInputElement) => {
    const times = ['tag-49', 'pop', 'tag-4', 'g-12', 'ta'].map((text) => {
      input.value = text;
      const start = performance.now();
      input.dispatchEvent(new Event('input'));
      return performance.now() - start;
    });
    return Math.max(...times);
  });
  expect(ms).toBeLessThan(100);
  await tags.fill('tag');
  await expect(popup.getByRole('option').first()).toContainText('tag-0');
  await tags.fill('POP');
  await tags.press('ArrowDown');
  await tags.press('Enter');
  await expect(popup.getByRole('button', { name: 'Remove popular tag' })).toBeVisible();
  await tags.press('Backspace');
  await expect(popup.getByRole('button', { name: 'Remove popular tag' })).toBeHidden();
});

test('Save and close tab closes the tab', async ({ context }) => {
  const { site, popup } = await openPopup(context, PAGE);
  await Promise.all([site.waitForEvent('close'), popup.getByRole('button', { name: 'Save and close tab' }).click()]);
  const library = await open(context, 'library.html');
  await expect(library.getByRole('option', { name: /A made-up page/ })).toBeVisible();
});

test('Save and close tab keeps the tab open when saving fails', async ({ context }) => {
  const { site, popup } = await openPopup(context, PAGE);
  await popup.evaluate(() => {
    IDBObjectStore.prototype.put = () => { throw new DOMException('No space', 'QuotaExceededError'); };
  });
  await popup.getByRole('button', { name: 'Save and close tab' }).click();
  await expect(popup.getByRole('alert').filter({ hasText: 'free disk space' })).toBeVisible();
  expect(site.isClosed()).toBe(false);
});
