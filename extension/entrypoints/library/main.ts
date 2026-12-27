import { explain } from '../../src/errors';
import { detailsPane } from '../../src/library/details';
import { LibraryIndex, matchesInHighlights, matchingAnnotation, matchingText, type Filters, type Item, type View } from '../../src/library/search';
import { snippet } from '../../src/library/snippet';
import { announceChange, type Message } from '../../src/messages';
import { Library } from '../../src/store/library';
import { childrenOf, withOuter } from '../../src/store/tree';
import type { CollectionRecord } from '../../src/store/types';
import { backupStatus } from '../../src/ui/backup-status';
import { button, confirmButton, count, day, el, newId, required } from '../../src/ui/dom';
import { tokenField } from '../../src/ui/token-field';
import { virtualList } from '../../src/ui/virtual-list';

const library = new Library();
const nav = required<HTMLElement>('#nav');
const main = required<HTMLElement>('#main');
const asked = new URLSearchParams(location.search);

let index = new LibraryIndex({ pages: [], searchText: [], collections: [] });
let tagCounts: [string, number][] = [];
let chosen: string | null = asked.get('item');
let results: Item[] = [];
const filters: Filters = {
  view: { kind: 'all' }, query: asked.get('q') ?? '', tags: [], state: 'any', highlightsOnly: false,
};

// ---- the list

const search = el('input', { id: newId('search'), class: 'search', type: 'search', placeholder: 'Search titles, URLs, tags, authors, notes and highlights', value: filters.query });
const heading = el('h1', { tabindex: -1 }, 'Everything');
const collectionTools = el('div', { class: 'row' });
const resultCount = el('div', { role: 'status', class: 'soft' });
const empty = el('div', { class: 'empty', hidden: true });
const backup = backupStatus(library);
const tagFilter = tokenField({
  label: 'Tags', values: [], options: () => tagCounts.map(([label, n]) => ({ label, count: n })), allowNew: false,
  onChange: () => { filters.tags = tagFilter.values(); find(true); },
});
const state = el('select', { id: newId('state') }, el('option', { value: 'any' }, 'Inbox and read'), el('option', { value: 'inbox' }, 'In inbox'), el('option', { value: 'read' }, 'Read'));
const highlightsOnly = el('input', { type: 'checkbox' });

/** The part of a highlight to show for each page listed, for the present search. Replaced with every new list. */
let snippets = new Map<string, string>();

/** The line that shows why a page was found. Its highlights are read now, and only this line can receive them. */
function highlightLine(key: string): HTMLElement {
  const line = el('div', { class: 'cut' }, snippets.get(key));
  if (snippets.has(key)) return line;
  const [known, query] = [snippets, filters.query];
  library.annotationsFor(key).then(
    (annotations) => {
      const hit = matchingAnnotation(annotations, query);
      const text = hit ? `"${snippet(matchingText(hit, query), query)}"` : '';
      known.set(key, text);
      line.textContent = text;
    },
    (error: unknown) => { line.textContent = explain(error, 'reading the highlights'); },
  );
  return line;
}

const list = virtualList<Item>({
  label: 'Saved items',
  rowHeight: 92,
  keyOf: (item) => item.page.key,
  render: (item) => {
    const { page, highlights } = item;
    const meta = [page.key, highlights.count ? count(highlights.count, 'highlight or note', 'highlights and notes') : '', page.inbox ? 'in inbox' : ''].filter(Boolean).join(', ');
    return el('div', {},
      el('div', { class: 'line' }, el('span', { class: 'cut title' }, page.title || page.url), el('span', { class: 'date soft' }, day(page.savedAt))),
      el('div', { class: 'cut soft' }, meta),
      matchesInHighlights(item, filters.query) ? highlightLine(page.key) : el('div', { class: 'cut' }, page.tags.join(', ')));
  },
  onChoose: ({ page: { key } }) => {
    const show = () => { chosen = key; details.show(index.get(key)); };
    const free = details.canLeave(() => {
      show();
      list.mark(key);
      // The button that agreed to it is gone.
      focusList();
    });
    if (free) show();
    else list.mark(chosen); // The page being edited stays the chosen one.
  },
});

const details = detailsPane({
  pane: required<HTMLElement>('#details'),
  library,
  collections: () => index.collections,
  current: (key) => index.get(key),
  async onChanged(keys, show) {
    chosen = show;
    await reload(keys);
    if (show === null) focusList();
  },
  onClose() {
    chosen = null;
    list.mark(null);
    details.show(undefined);
    focusList();
  },
});

/** For when the focused control is gone. An empty list is hidden, so it cannot take the focus. */
const focusList = () => (list.node.hidden ? search : list.node).focus();

search.addEventListener('input', () => { filters.query = search.value; find(true); });
state.addEventListener('change', () => { filters.state = state.value as Filters['state']; find(true); });
highlightsOnly.addEventListener('change', () => { filters.highlightsOnly = highlightsOnly.checked; find(true); });

function clearFilters() {
  Object.assign(filters, { query: '', tags: [], state: 'any', highlightsOnly: false });
  search.value = '';
  tagFilter.set([]);
  state.value = 'any';
  highlightsOnly.checked = false;
  find(true);
  search.focus();
}

const isFiltered = () => filters.query.trim() !== '' || filters.tags.length > 0 || filters.state !== 'any' || filters.highlightsOnly;

function find(toTop: boolean) {
  results = index.find(filters);
  snippets = new Map();
  resultCount.textContent = count(results.length, 'item');
  list.node.hidden = results.length === 0;
  empty.hidden = results.length > 0;
  if (!results.length) {
    if (isFiltered()) empty.replaceChildren(el('p', {}, 'Nothing matches your search and filters.'), button('Clear search and filters', clearFilters));
    else if (filters.view.kind === 'inbox') empty.replaceChildren(el('p', {}, 'Your inbox is clear. New saves appear here.'));
    else if (filters.view.kind === 'collection') empty.replaceChildren(el('p', {}, 'Nothing in this collection yet. Add it to a page under Edit.'));
    else empty.replaceChildren(el('p', {}, 'Nothing saved yet. Save a page from the toolbar, or bring in the bookmarks you already have.'), el('a', { class: 'button', href: '/options.html' }, 'Import bookmarks'));
  }
  list.show(results, toTop);
}

// ---- views and collections

const sameView = (a: View, b: View) => a.kind === b.kind && (a.kind !== 'collection' || b.kind !== 'collection' || a.id === b.id);

// Only the views are redrawn, so a name being typed below them is kept.
const views = el('div', { class: 'views' });
let viewButtons: { view: View; button: HTMLButtonElement }[] = [];
const createProblem = el('div', { role: 'alert', class: 'problem' });
const newName = el('input', { type: 'text', 'aria-label': 'New collection name', placeholder: 'New collection' });
const create = el('form', {}, newName, el('button', { type: 'submit' }, 'Add'));
create.addEventListener('submit', (e) => {
  e.preventDefault();
  void changeCollections(createProblem, 'creating the collection', async () => {
    await library.createCollection(newName.value);
    newName.value = '';
  });
});
newName.addEventListener('input', () => { createProblem.textContent = ''; });
nav.append(views, create, createProblem,
  el('div', { class: 'foot' }, backup.status, el('a', { href: '/options.html' }, 'Settings, import and restore')));

function markView() {
  for (const { view, button } of viewButtons) button.setAttribute('aria-current', String(sameView(view, filters.view)));
}

function openView(view: View) {
  filters.view = view;
  markView();
  drawHeading();
  find(true);
}

function drawNav() {
  const counts = index.viewCounts();
  const focused = viewButtons.find(({ button }) => button === document.activeElement)?.view;
  viewButtons = [];
  const link = (label: string, n: number, view: View) => {
    const b = button('', () => openView(view));
    b.className = 'view';
    b.append(el('span', {}, label), el('span', { class: 'count' }, n.toLocaleString()));
    viewButtons.push({ view, button: b });
    return b;
  };
  // Nested lists, so that screen readers announce the levels too.
  const inside = childrenOf(index.collections);
  const branch = (parent: string | null): HTMLElement | '' => {
    const children = inside.get(parent) ?? [];
    return children.length === 0 ? '' : el('ul', parent === null ? { 'aria-label': 'Collections' } : {}, ...children.map((c) =>
      el('li', {}, link(c.name, counts.collections.get(c.id) ?? 0, { kind: 'collection', id: c.id }), branch(c.id))));
  };
  views.replaceChildren(
    link('Inbox', counts.inbox, { kind: 'inbox' }),
    link('Everything', counts.all, { kind: 'all' }),
    el('h2', {}, 'Collections'),
    branch(null),
  );
  markView();
  if (focused) viewButtons.find(({ view }) => sameView(view, focused))?.button.focus();
}

function cancelTool() {
  drawHeading();
  collectionTools.querySelector('button')?.focus();
}

function drawHeading() {
  const { view } = filters;
  const collection = view.kind === 'collection' ? index.collections.find((c) => c.id === view.id) : undefined;
  if (view.kind === 'collection' && !collection) {
    filters.view = { kind: 'all' };
    markView();
    drawHeading();
    return;
  }
  const title = view.kind === 'inbox' ? 'Inbox' : (collection?.name ?? 'Everything');
  heading.textContent = title;
  document.title = `${title} - Library`;
  collectionTools.replaceChildren();
  if (!collection) return;
  const problem = el('span', { role: 'alert', class: 'problem' });
  collectionTools.append(
    button('Rename', () => {
      const name = el('input', { type: 'text', 'aria-label': 'Collection name', value: collection.name });
      const form = el('form', { class: 'row' }, name, el('button', { type: 'submit', class: 'primary' }, 'Rename'), button('Cancel', cancelTool));
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        void changeCollections(problem, 'renaming the collection', () => library.renameCollection(collection.id, name.value));
      });
      collectionTools.replaceChildren(form, problem);
      name.select();
    }),
    button('Move', () => {
      const form = moveForm(collection, problem);
      collectionTools.replaceChildren(form, problem);
      form.querySelector('select')?.focus();
    }),
    confirmButton('Delete collection', deleteQuestion(collection), 'Delete',
      () => void changeCollections(problem, 'deleting the collection', () => library.deleteCollection(collection.id))),
    problem,
  );
}

function deleteQuestion(collection: CollectionRecord): string {
  const holdsOthers = childrenOf(index.collections).has(collection.id);
  return `Delete the collection? Its pages stay in your library.${holdsOthers ? ' Collections inside it move up a level.' : ''}`;
}

/** Offers every collection except this one and those inside it. */
function moveForm(collection: CollectionRecord, problem: HTMLElement): HTMLElement {
  const outer = withOuter(index.collections);
  const nameOf = new Map(index.collections.map((c) => [c.id, c.name]));
  const label = (id: string) => (outer.get(id) ?? []).map((o) => nameOf.get(o) ?? '').reverse().join(' / ');
  const choices = index.collections
    .filter((c) => !outer.get(c.id)?.includes(collection.id))
    .map((c) => ({ id: c.id, label: label(c.id) }))
    .sort((a, b) => a.label.localeCompare(b.label));
  const current = outer.get(collection.id)?.[1];
  const select = el('select', { id: newId('inside') },
    el('option', { value: '' }, 'None (top level)'),
    ...choices.map((c) => el('option', { value: c.id, selected: c.id === current }, c.label)));
  const form = el('form', { class: 'row' },
    el('label', { for: select.id }, 'Inside'), select, el('button', { type: 'submit', class: 'primary' }, 'Move'), button('Cancel', cancelTool));
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    void changeCollections(problem, 'moving the collection', () => library.moveCollection(collection.id, select.value || null));
  });
  return form;
}

async function changeCollections(problem: HTMLElement, doing: string, work: () => Promise<void>) {
  problem.textContent = '';
  try {
    await work();
    await announceChange(null);
    await reload(null);
    // The form or button that was used is gone.
    if (document.activeElement === document.body) heading.focus();
  } catch (error) {
    problem.textContent = explain(error, doing);
  }
}

// ---- keeping up with changes

/** Reads changed pages again, or everything if keys is null, and redraws. */
async function reload(keys: string[] | null) {
  if (keys === null) {
    index = new LibraryIndex(await library.loadList());
  } else {
    for (const key of new Set(keys)) {
      const { page, searchText } = await library.listEntry(key);
      index.update(key, page, searchText);
    }
  }
  [index.collections, tagCounts] = await Promise.all([library.listCollections(), library.tagCounts()]);
  drawNav();
  // Saving a page changes no collection, so a form open in the heading is kept.
  if (keys === null) drawHeading();
  find(false);
  list.mark(chosen);
  // Never replace a form the user is filling in, or redraw a page that did not change.
  const isUnchanged = keys !== null && chosen !== null && !keys.includes(chosen);
  if (!details.isEditing() && !isUnchanged) details.show(chosen === null ? undefined : index.get(chosen));
  await backup.refresh();
}

browser.runtime.onMessage.addListener((message: Message) => {
  if (message.type === 'library-changed') void reload(message.keys);
  return false;
});
document.addEventListener('visibilitychange', () => { if (!document.hidden) void backup.refresh(); });
setInterval(() => void backup.refresh(), 60_000);

main.append(
  backup.alert,
  el('div', {}, el('label', { class: 'sr-only', for: search.id }, 'Search your library'), search),
  el('div', { class: 'heading' }, heading, collectionTools),
  el('div', { class: 'filters' }, tagFilter.node, el('div', { class: 'field' }, el('label', { for: state.id }, 'Show'), state), el('label', { class: 'check' }, highlightsOnly, 'With highlights')),
  resultCount, empty, list.node,
);
resultCount.textContent = 'Opening your library...';
reload(null).then(
  () => {
    list.mark(chosen, true);
    search.focus();
  },
  (error: unknown) => { resultCount.textContent = explain(error, 'opening your library'); },
);
