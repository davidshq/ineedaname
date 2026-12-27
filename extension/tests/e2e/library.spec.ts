import type { Page } from '@playwright/test';
import { makeLibrary } from '../support/generate';
import { expect, holdReads, open, openPopup, restore, savePage, test, url } from './fixtures';

const items = (page: Page) => page.getByRole('listbox', { name: 'Saved items' }).getByRole('option');
const search = (page: Page) => page.getByRole('searchbox', { name: 'Search your library' });

test('finds highlights, combines words and filters, and offers a way back from nothing', async ({ context }) => {
  await restore(context, makeLibrary(1000, 80));
  const page = await open(context, 'library.html');
  await search(page).fill('quote13');
  await expect(items(page)).toHaveCount(1);
  await expect(items(page).first()).toContainText('quote13');
  await items(page).first().click();
  const details = page.getByRole('complementary', { name: 'Selected item' });
  await expect(details.getByRole('heading', { name: '8 highlights' })).toBeVisible();
  await expect(details.getByText('quote13')).toBeVisible();

  await search(page).fill('');
  await page.getByLabel('With highlights').check();
  await expect(page.getByText('10 items')).toBeVisible();
  await page.getByLabel('Show').selectOption('read');
  await expect(page.getByText('9 items')).toBeVisible();
  await search(page).fill('nothing-has-this');
  await expect(page.getByText('Nothing matches your search and filters.')).toBeVisible();
  await page.getByRole('button', { name: 'Clear search and filters' }).click();
  await expect(page.getByText('1,000 items')).toBeVisible();

  await page.getByRole('combobox', { name: 'Tags' }).fill('tag-1');
  const suggestion = page.getByRole('listbox', { name: 'Tags suggestions' }).getByRole('option').first();
  const uses = Number((await suggestion.locator('.count').textContent()) ?? '0');
  await suggestion.click();
  await expect(page.getByText(uses === 1 ? '1 item' : `${uses} items`, { exact: true })).toBeVisible();
});

test('shows the matching highlight when another word matches the title', async ({ context }) => {
  const data = makeLibrary(1, 1);
  const [saved] = data.pages;
  const [note] = data.annotations;
  if (!saved || !note) throw new Error('empty');
  saved.title = 'Recipe';
  note.quote = 'contains saffron';
  note.note = 'unrelated remark';
  await restore(context, data);
  const page = await open(context, 'library.html');
  await search(page).fill('recipe saffron');
  await expect(items(page)).toContainText(['contains saffron']);
});

test('edits, marks as read and deletes an item', async ({ context }) => {
  await savePage(context, 'https://example.com/a');
  const page = await open(context, 'library.html');
  await page.getByRole('button', { name: /^Inbox/ }).click();
  await items(page).first().click();
  const details = page.getByRole('complementary');
  await expect(details.getByRole('link', { name: 'Open page' })).toHaveAttribute('href', 'https://example.com/a');
  await details.getByRole('button', { name: 'Edit' }).click();
  await details.getByLabel('Title').fill('Renamed');
  await details.getByLabel('URL').fill('https://example.com/moved');
  await details.getByRole('button', { name: 'Save changes' }).click();
  await expect(details.getByRole('heading', { name: 'Renamed' })).toBeVisible();
  await expect(items(page)).toContainText(['example.com/moved']);
  await details.getByRole('button', { name: 'Mark as read' }).click();
  await expect(page.getByText('Your inbox is clear.', { exact: false })).toBeVisible();
  await page.getByRole('button', { name: /^Everything/ }).click();
  await items(page).first().click();
  await details.getByRole('button', { name: 'Delete' }).click();
  await details.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(page.getByText('Nothing saved yet.', { exact: false })).toBeVisible();
});

test('creates, renames and deletes a collection, keeping its pages', async ({ context }) => {
  const page = await open(context, 'library.html');
  await page.getByLabel('New collection name').fill('Recipes');
  await page.getByLabel('New collection name').press('Enter');
  await expect(page.getByRole('button', { name: /^Recipes/ })).toBeVisible();
  await savePage(context, 'https://example.com/bread', async (popup) => {
    await popup.getByRole('combobox', { name: 'Collections' }).fill('rec');
    await popup.getByRole('combobox', { name: 'Collections' }).press('ArrowDown');
    await popup.getByRole('combobox', { name: 'Collections' }).press('Enter');
  });
  // Chrome slows down tabs that are not in front.
  await page.bringToFront();
  await page.getByRole('button', { name: /^Recipes/ }).click();
  await expect(items(page)).toHaveCount(1);
  await page.getByRole('button', { name: 'Rename' }).click();
  await page.getByLabel('Collection name', { exact: true }).fill('Baking');
  await page.getByLabel('Collection name', { exact: true }).press('Enter');
  await expect(page.getByRole('heading', { name: 'Baking' })).toBeVisible();
  await page.getByRole('button', { name: 'Delete collection' }).click();
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Everything' })).toBeVisible();
  await expect(items(page)).toHaveCount(1);
});

test('nests collections by keyboard, lists what is inside, and moves them up on delete', async ({ context }) => {
  const data = makeLibrary(3);
  data.pages.forEach((p, i) => { p.collections = i === 0 ? ['c2'] : i === 1 ? ['c1', 'c2'] : []; });
  data.collections = data.collections.slice(0, 3);
  await restore(context, data);
  const page = await open(context, 'library.html');
  const views = page.getByRole('list', { name: 'Collections' });
  const view = (i: number) => views.getByRole('button', { name: new RegExp(`^Collection ${i}`) });
  const move = async (i: number, inside: string, notOffered: string[]) => {
    await view(i).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { name: `Collection ${i}` })).toBeVisible();
    await page.getByRole('button', { name: 'Move', exact: true }).focus();
    await page.keyboard.press('Enter');
    const select = page.getByLabel('Inside');
    await expect(select).toBeFocused();
    const offered = await select.getByRole('option').allTextContents();
    for (const name of notOffered) expect(offered.filter((o) => o.endsWith(name))).toEqual([]);
    await page.keyboard.type(inside);
    await page.keyboard.press('Tab');
    await page.keyboard.press('Enter');
  };
  await move(2, 'Collection 1', ['Collection 2']);
  await expect(views.getByRole('listitem').filter({ hasText: 'Collection 1' }).getByRole('listitem')).toContainText(['Collection 2']);
  await move(1, 'Collection 0', ['Collection 1', 'Collection 2']);
  await expect(view(0)).toHaveText('Collection 02');
  await view(0).click();
  await expect(items(page)).toHaveCount(2);

  await view(1).click();
  await page.getByRole('button', { name: 'Delete collection' }).click();
  await expect(page.getByText('Collections inside it move up a level.', { exact: false })).toBeVisible();
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(view(1)).toHaveCount(0);
  await expect(views.getByRole('listitem').filter({ hasText: 'Collection 0' }).getByRole('listitem')).toHaveText(['Collection 22']);
  await expect(view(0)).toHaveText('Collection 02');
});

test('shows publication details and highlight collections, and never asks for the preview image', async ({ context }) => {
  const data = makeLibrary(1, 1);
  const [saved] = data.pages;
  const [note] = data.annotations;
  if (!saved || !note) throw new Error('empty');
  Object.assign(saved, { authors: ['Zed First', 'Amy Second'], publication: 'The Paper', accessedAt: 1_200_000_000_000, previewUrl: 'https://images.example/i.png', collections: [] });
  note.collections = ['c4'];
  await restore(context, data);
  const asked: string[] = [];
  context.on('request', (r) => asked.push(r.url()));
  const page = await open(context, 'library.html');
  await search(page).fill('amy second');
  await items(page).first().click();
  const details = page.getByRole('complementary');
  await expect(details.getByText('By Zed First, Amy Second')).toBeVisible();
  await expect(details.getByText('Publication: The Paper')).toBeVisible();
  await expect(details.getByText(/^Published: /)).toBeVisible();
  await expect(details.getByText(/^Accessed: /)).toBeVisible();
  await expect(details.getByText(/In Collection 4$/)).toBeVisible();
  await page.getByRole('button', { name: /^Collection 4/ }).click();
  await expect(items(page)).toHaveCount(1);
  expect(asked.length).toBeGreaterThan(0);
  expect(asked.filter((u) => !u.startsWith('chrome-extension://'))).toEqual([]);
});

test('shows text from web pages as text, never as markup or a script link', async ({ context }) => {
  const data = makeLibrary(1, 1);
  const [page0] = data.pages;
  const [note] = data.annotations;
  if (!page0 || !note) throw new Error('empty');
  page0.title = '<img src=x onerror="document.title=1">';
  page0.url = 'javascript:alert(1)';
  note.quote = '<script>1</script><b>bold</b>';
  await restore(context, data);
  const page = await open(context, 'library.html');
  await items(page).first().click();
  const details = page.getByRole('complementary');
  await expect(details.getByRole('heading', { level: 2 })).toHaveText(page0.title);
  await expect(details.getByText(note.quote)).toBeVisible();
  await expect(details.getByRole('link')).toHaveCount(0);
});

test('a page saved elsewhere appears, and an open edit form is left alone', async ({ context }) => {
  await savePage(context, 'https://example.com/a');
  const page = await open(context, 'library.html');
  await items(page).first().click();
  await page.getByRole('button', { name: 'Edit' }).click();
  await page.getByLabel('Title').fill('Half typed');
  await savePage(context, 'https://example.com/b');
  await expect(items(page)).toHaveCount(2);
  await expect(page.getByLabel('Title')).toHaveValue('Half typed');
});

test('saving an edit form keeps what was changed elsewhere while it was open', async ({ context }) => {
  const address = 'https://example.com/a';
  await savePage(context, address);
  const library = await open(context, 'library.html');
  await items(library).first().click();
  await library.getByRole('button', { name: 'Edit' }).click();
  const [stale, other] = [(await openPopup(context, address)).popup, (await openPopup(context, address)).popup];
  for (const popup of [stale, other]) await popup.getByRole('button', { name: 'Edit details' }).click();

  await other.getByRole('combobox', { name: 'Tags' }).fill('bread');
  await other.getByRole('combobox', { name: 'Collections' }).fill('To cook');
  await other.getByRole('button', { name: 'Save changes' }).click();
  await expect(other.getByRole('status')).toContainText('Saved.');

  const details = library.getByRole('complementary');
  await details.getByLabel('Title').fill('Renamed');
  await details.getByRole('button', { name: 'Save changes' }).click();
  await expect(details.getByRole('heading', { name: 'Renamed' })).toBeVisible();
  await expect(details.getByText('bread', { exact: true })).toBeVisible();
  await expect(details.getByText('In To cook')).toBeVisible();

  await stale.getByLabel('Description').fill('Why I kept it');
  await stale.getByRole('button', { name: 'Save changes' }).click();
  await expect(stale.getByRole('heading', { name: 'Renamed' })).toBeVisible();
  for (const text of ['bread', 'Why I kept it']) await expect(stale.getByText(text, { exact: true })).toBeVisible();
  await expect(stale.getByText(/ in To cook\. Private\./)).toBeVisible();
});

test('warns after three days of changes without a backup', async ({ context }) => {
  await savePage(context, 'https://example.com/a');
  const page = await context.newPage();
  await page.clock.install({ time: Date.now() + 3 * 24 * 3600 * 1000 + 1000 });
  await page.goto(url('library.html'));
  await expect(page.getByRole('alert').filter({ hasText: 'not in any backup' })).toBeVisible();
});

test('keeps the keyboard focus when what had it is redrawn', async ({ context }) => {
  await savePage(context, 'https://example.com/a');
  const page = await open(context, 'library.html');
  await expect(items(page)).toHaveCount(1);
  const press = async (name: string | RegExp) => {
    await page.getByRole('button', { name, exact: true }).focus();
    await page.keyboard.press('Enter');
  };
  await press(/^Inbox/);
  await expect(page.getByRole('heading', { name: 'Inbox' })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Inbox/ })).toBeFocused();
  await items(page).first().click();
  await press('Mark as read');
  await expect(page.getByRole('button', { name: 'Move to inbox' })).toBeFocused();
  await press('Edit');
  await expect(page.getByLabel('Title')).toBeFocused();
  await press('Cancel');
  await expect(page.getByRole('button', { name: 'Move to inbox' })).toBeFocused();

  await page.getByLabel('New collection name').press('Enter');
  await expect(page.getByText('Give the collection a name.')).toBeVisible();
  await page.getByLabel('New collection name').fill('Recipes');
  await expect(page.getByText('Give the collection a name.')).toBeHidden();
  await page.keyboard.press('Enter');
  await expect(page.getByLabel('New collection name')).toHaveValue('');
  await expect(page.getByLabel('New collection name')).toBeFocused();
  await press(/^Recipes/);
  await press('Rename');
  await press('Cancel');
  await expect(page.getByRole('button', { name: 'Rename' })).toBeFocused();
  await press('Delete collection');
  await page.getByRole('main').getByRole('button', { name: 'Delete', exact: true }).press('Enter');
  await expect(page.getByRole('heading', { name: 'Everything' })).toBeFocused();

  const deletePage = page.getByRole('complementary').getByRole('button', { name: 'Delete', exact: true });
  await deletePage.press('Enter');
  await expect(page.getByText('Delete this page?')).toBeVisible();
  await deletePage.press('Enter');
  await expect(page.getByText('Nothing saved yet.', { exact: false })).toBeVisible();
  await expect(page.getByRole('searchbox')).toBeFocused();
});

test('a new collection name being typed survives a save made elsewhere', async ({ context }) => {
  const page = await open(context, 'library.html');
  await expect(page.getByText('Nothing saved yet.', { exact: false })).toBeVisible();
  await page.getByLabel('New collection name').fill('Half typed');
  await savePage(context, 'https://example.com/a');
  await expect(items(page)).toHaveCount(1);
  await expect(page.getByLabel('New collection name')).toHaveValue('Half typed');
});

test('a question about deleting a page stays open when another page is saved elsewhere', async ({ context }) => {
  await savePage(context, 'https://example.com/a');
  const page = await open(context, 'library.html');
  await items(page).first().click();
  const details = page.getByRole('complementary');
  await details.getByRole('button', { name: 'Delete', exact: true }).press('Enter');
  await expect(details.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await savePage(context, 'https://example.com/b');
  await expect(items(page)).toHaveCount(2);
  await expect(details.getByText('Delete this page?')).toBeVisible();
  await expect(details.getByRole('button', { name: 'Cancel' })).toBeFocused();
});

test('a collection being renamed is left alone when a page is saved elsewhere', async ({ context }) => {
  const page = await open(context, 'library.html');
  await page.getByLabel('New collection name').fill('Recipes');
  await page.getByLabel('New collection name').press('Enter');
  await page.getByRole('button', { name: /^Recipes/ }).click();
  await page.getByRole('button', { name: 'Rename' }).click();
  const name = page.getByLabel('Collection name', { exact: true });
  await name.fill('Half typed');
  await savePage(context, 'https://example.com/a');
  await expect(page.getByRole('button', { name: /^Inbox/ })).toContainText('1');
  await expect(name).toHaveValue('Half typed');
  await expect(name).toBeFocused();
  await name.press('Enter');
  await expect(page.getByRole('heading', { name: 'Half typed' })).toBeFocused();
});

test('highlights that are read slowly appear on their own row and page only', async ({ context }) => {
  // Ten pages with 8 highlights each: a0 to a7 on the first, and so on.
  await restore(context, makeLibrary(10, 80));
  const release = await holdReads(context, 'annotations');
  const page = await open(context, 'library.html');
  await expect(page.getByText('10 items')).toBeVisible();
  const details = page.getByRole('complementary');

  // Each search is made before the highlights of the one before have arrived.
  await search(page).fill('quote13');
  await expect(items(page)).toHaveCount(1);
  await items(page).first().click();
  const first = await details.getByRole('heading', { level: 2 }).textContent();
  await expect(details.getByRole('status')).toHaveText('Reading highlights...');
  await search(page).fill('quote7');
  // a7 on the first page, a70 and a71 on the ninth, and the rest of the seventies on the tenth.
  await expect(items(page)).toHaveCount(3);
  await search(page).fill('quote42');
  await expect(items(page)).toHaveCount(1);
  await items(page).first().click();
  // The new page's details and buttons do not wait for its highlights.
  await expect(details.getByRole('heading', { level: 2 })).not.toHaveText(first ?? '');
  await expect(details.getByRole('button', { name: 'Delete' })).toBeVisible();
  await expect(details.getByText(/quote\d/)).toHaveCount(0);

  await release();
  await expect(items(page).first()).toContainText('quote42');
  await expect(details.getByRole('heading', { name: '8 highlights' })).toBeVisible();
  await expect(details.getByText(/quote\d/)).toHaveText([40, 41, 42, 43, 44, 45, 46, 47].map((n) => new RegExp(`quote${n}$`)));

  // Another highlight of the same page.
  for (const text of ['quote64', 'quote71']) {
    await search(page).fill(text);
    await expect(items(page)).toHaveCount(1);
    await expect(items(page).first()).toContainText(text);
  }
});

test('an edit form that is ready too late does not replace the page chosen since', async ({ context }) => {
  await restore(context, makeLibrary(2));
  const page = await open(context, 'library.html');
  const details = page.getByRole('complementary');
  await items(page).nth(0).click();
  const release = await holdReads(context, 'collections');
  await details.getByRole('button', { name: 'Edit' }).click();
  await items(page).nth(1).click();
  const chosen = (await details.getByRole('heading', { level: 2 }).textContent()) ?? '';
  await release();
  // Listing a page saved now takes reads that come after those of the form.
  await savePage(context, 'https://example.com/a');
  await expect(items(page)).toHaveCount(3);
  await expect(details.getByRole('heading', { level: 2 })).toHaveText(chosen);
  await expect(details.getByLabel('Title')).toHaveCount(0);
});

test('cancelling an edit shows the page as it is now', async ({ context }) => {
  const address = 'https://example.com/a';
  await savePage(context, address);
  const page = await open(context, 'library.html');
  const details = page.getByRole('complementary');
  await items(page).first().click();
  await details.getByRole('button', { name: 'Edit' }).click();
  await expect(details.getByLabel('Title')).toBeFocused();
  const { popup } = await openPopup(context, address);
  await popup.getByRole('button', { name: 'Mark as read' }).click();
  await expect(items(page).first()).not.toContainText('in inbox');
  await page.bringToFront();
  await details.getByRole('button', { name: 'Cancel' }).press('Enter');
  await expect(details.getByRole('button', { name: 'Move to inbox' })).toBeFocused();

  // When another tab deleted the page, there is nothing left to show.
  await details.getByRole('button', { name: 'Edit' }).click();
  await expect(details.getByLabel('Title')).toBeFocused();
  const other = await open(context, 'library.html');
  await items(other).first().click();
  await other.getByRole('button', { name: 'Delete' }).click();
  await other.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(items(page)).toHaveCount(0);
  await page.bringToFront();
  await details.getByRole('button', { name: 'Cancel' }).press('Enter');
  await expect(details.getByRole('button')).toHaveCount(0);
  await expect(search(page)).toBeFocused();
});

test('choosing another item asks before it discards an edit', async ({ context }) => {
  await restore(context, makeLibrary(3));
  const page = await open(context, 'library.html');
  const details = page.getByRole('complementary');
  const list = page.getByRole('listbox', { name: 'Saved items' });
  await items(page).nth(0).click();
  await details.getByRole('button', { name: 'Edit' }).click();
  await details.getByLabel('Description').fill('Half typed');

  await items(page).nth(1).click();
  await expect(details.getByRole('alert').filter({ hasText: 'Discard your changes' })).toBeVisible();
  await expect(items(page).nth(0)).toHaveAttribute('aria-selected', 'true');
  await expect(details.getByRole('button', { name: 'Keep editing' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(details.getByText('Discard your changes')).toHaveCount(0);
  await expect(details.getByLabel('Title')).toBeFocused();
  await expect(details.getByLabel('Description')).toHaveValue('Half typed');

  // The arrow keys choose an item too.
  await list.press('ArrowDown');
  await details.getByRole('button', { name: 'Discard changes' }).click();
  await expect(details.getByLabel('Description')).toHaveCount(0);
  await expect(items(page).nth(1)).toHaveAttribute('aria-selected', 'true');
  await expect(list).toBeFocused();

  // An untouched form closes without a question.
  await details.getByRole('button', { name: 'Edit' }).click();
  await expect(details.getByLabel('Title')).toBeFocused();
  await items(page).nth(0).click();
  await expect(details.getByLabel('Title')).toHaveCount(0);
  await expect(items(page).nth(0)).toHaveAttribute('aria-selected', 'true');
  await expect(details.getByText('Half typed')).toHaveCount(0);
});

test('an edit form stays open until its save is done, and offers no discard meanwhile', async ({ context }) => {
  await restore(context, makeLibrary(3));
  const page = await open(context, 'library.html');
  const details = page.getByRole('complementary');
  await items(page).nth(0).click();
  await details.getByRole('button', { name: 'Edit' }).click();
  await details.getByLabel('Title').fill('Renamed');
  await items(page).nth(1).click();
  await expect(details.getByRole('button', { name: 'Discard changes' })).toBeVisible();

  const release = await holdReads(context, 'collections');
  await page.bringToFront();
  await details.getByRole('button', { name: 'Save changes' }).click();
  await expect(details.getByRole('button', { name: 'Discard changes' })).toHaveCount(0);
  await items(page).nth(1).click();
  await expect(details.getByText('Your changes are still being saved.')).toBeVisible();
  await expect(details.getByRole('button', { name: 'Discard changes' })).toHaveCount(0);
  await expect(items(page).nth(0)).toHaveAttribute('aria-selected', 'true');
  await release();
  await expect(details.getByRole('heading', { name: 'Renamed' })).toBeVisible();
  await items(page).nth(1).click();
  await expect(details.getByRole('heading', { name: 'Renamed' })).toHaveCount(0);
});

test('a collection renamed while an edit form is open stays the same collection', async ({ context }) => {
  await savePage(context, 'https://example.com/a', (popup) => popup.getByRole('combobox', { name: 'Collections' }).fill('Old name'));
  const page = await open(context, 'library.html');
  const details = page.getByRole('complementary');
  await items(page).first().click();
  await details.getByRole('button', { name: 'Edit' }).click();
  await expect(details.getByLabel('Title')).toBeFocused();

  const other = await open(context, 'library.html');
  await other.getByRole('button', { name: 'Old name' }).click();
  await other.getByRole('button', { name: 'Rename' }).click();
  await other.getByLabel('Collection name', { exact: true }).fill('Better name');
  await other.getByRole('button', { name: 'Rename' }).click();
  await expect(page.getByRole('button', { name: 'Better name' })).toBeVisible();

  await page.bringToFront();
  await details.getByRole('combobox', { name: 'Collections' }).fill('Extra');
  await details.getByRole('button', { name: 'Save changes' }).click();
  await expect(details.getByText('In Better name, Extra')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Old name' })).toHaveCount(0);
});
