import { UserError, explain } from '../../src/errors';
import { announceChange } from '../../src/messages';
import { AlreadySavedError, CannotSaveError, Library } from '../../src/store/library';
import type { EnteredFields, PageRecord } from '../../src/store/types';
import { button, confirmButton, count, day, el, required } from '../../src/ui/dom';
import { pageForm } from '../../src/ui/page-form';
import { addressToSave } from '../../src/url/address';
import { normalizeUrl } from '../../src/url/normalize';

const library = new Library();
const main = required<HTMLElement>('#main');

const openLibrary = async (query: Record<string, string> = {}) => {
  const search = new URLSearchParams(query).toString();
  await browser.tabs.create({ url: browser.runtime.getURL(`/library.html${search ? `?${search}` : ''}` as '/library.html') });
  window.close();
};

/** The tab being saved: the one in ?tabId=, or the active one. */
async function currentTab() {
  const wanted = new URLSearchParams(location.search).get('tabId');
  if (wanted !== null) return browser.tabs.get(Number(wanted));
  const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
  return tab;
}

required<HTMLFormElement>('#search').addEventListener('submit', (e) => {
  e.preventDefault();
  void openLibrary({ q: required<HTMLInputElement>('#query').value });
});

function showUnsavable() {
  main.replaceChildren(
    el('h1', {}, "This page can't be saved"),
    el('p', {}, 'Only web pages can be saved, not browser pages or files.'),
    el('div', { class: 'row' }, button('Open library', () => void openLibrary())),
  );
}

/** The form for a new page, or for changing a saved one. */
async function showForm(initial: EnteredFields, saved: PageRecord | null, tabId: number | undefined) {
  const form = await pageForm(library, initial);
  const status = el('div', { role: 'status', class: 'soft' });
  const problem = el('div', { role: 'alert', class: 'problem' });
  const buttons = el('div', { class: 'row' });

  const submit = async (closeTab: boolean) => {
    const all = buttons.querySelectorAll('button');
    all.forEach((b) => (b.disabled = true));
    form.addressProblem(null);
    problem.textContent = '';
    try {
      const values = await form.read();
      const key = saved ? await library.editPage(saved.key, values) : await library.savePage(values);
      await announceChange(saved ? [saved.key, key] : [key]);
      if (closeTab && tabId !== undefined) await browser.tabs.remove(tabId);
      if (closeTab) window.close();
      else await showSaved(key, tabId, 'Saved');
    } catch (error) {
      all.forEach((b) => (b.disabled = false));
      if (error instanceof AlreadySavedError) {
        form.addressProblem(error.message);
        problem.replaceChildren(button('Open the saved page', () => void openLibrary({ item: error.key })));
      } else if (error instanceof CannotSaveError) {
        form.addressProblem(error.message);
      } else {
        problem.textContent = explain(error, 'saving the page');
      }
    }
  };

  const save = button(saved ? 'Save changes' : 'Save', () => void submit(false), 'primary');
  buttons.append(save, saved ? button('Cancel', () => void showSaved(saved.key, tabId)) : button('Save and close tab', () => void submit(true)));
  main.replaceChildren(el('h1', {}, saved ? 'Edit details' : 'Save this page'), form.node, el('div', { class: 'actions' }, problem, status, buttons));
  save.focus();
}

async function showSaved(key: string, tabId: number | undefined, done = ''): Promise<void> {
  const [page, annotations, collections] = await Promise.all([library.getPage(key), library.annotationsFor(key), library.listCollections()]);
  if (!page) return showStart();
  const names = collections.filter((c) => page.collections.includes(c.id)).map((c) => c.name);
  const status = el('div', { role: 'status', class: 'soft' });
  const problem = el('div', { role: 'alert', class: 'problem' });

  const act = async (work: () => Promise<unknown>, next: () => Promise<void>) => {
    try {
      await work();
      await announceChange([key]);
      await next();
    } catch (error) {
      problem.textContent = explain(error, 'changing the page');
    }
  };
  const inInbox = page.inbox === 1;
  const toggle = button(inInbox ? 'Mark as read' : 'Move to inbox',
    () => void act(() => library.editPage(key, { inbox: inInbox ? 0 : 1 }), () => showSaved(key, tabId)), 'primary');

  main.replaceChildren(
    el('div', {},
      el('h1', {}, page.title || page.url),
      el('div', { class: 'soft' }, `${page.savedAt === null ? 'Saved' : `Saved ${day(page.savedAt)}`}${names.length ? ` in ${names.join(', ')}` : ''}${page.private ? '. Private.' : ''}`)),
    page.tags.length ? el('div', { class: 'row' }, ...page.tags.map((t) => el('span', { class: 'chip' }, t))) : '',
    page.description ? el('p', {}, page.description) : '',
    el('div', { class: 'row' }, toggle, button('Edit details', () => void showForm(page, page, tabId))),
    status,
    annotations.length ? el('p', { class: 'soft' }, `${count(annotations.length, 'highlight or note', 'highlights and notes')} in your library.`) : '',
    problem,
    el('div', { class: 'row spread' },
      button('Open in library', () => void openLibrary({ item: key }), 'quiet'),
      confirmButton('Delete page', annotations.length ? 'Delete it and its highlights?' : 'Delete it?', 'Delete',
        () => void act(() => library.deletePage(key), showStart))),
  );
  status.textContent = [done && `${done}.`, inInbox ? 'In your inbox.' : 'Read.'].filter(Boolean).join(' ');
  toggle.focus();
}

async function showStart(): Promise<void> {
  const tab = await currentTab();
  const url = tab?.url ?? '';
  const key = normalizeUrl(url);
  if (key === null) return showUnsavable();
  if (await library.getPage(key)) return showSaved(key, tab?.id);
  const { privateByDefault } = await library.settings();
  await showForm({ url: addressToSave(url), title: tab?.title ?? '', description: '', tags: [], collections: [], private: privateByDefault }, null, tab?.id);
}

showStart().catch((error: unknown) => {
  const message = error instanceof UserError ? error.message : explain(error, 'opening the popup');
  main.replaceChildren(el('p', { role: 'alert', class: 'problem' }, message));
});
