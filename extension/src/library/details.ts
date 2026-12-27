import { explain } from '../errors';
import { announceChange } from '../messages';
import type { Library } from '../store/library';
import type { AnnotationRecord, CollectionRecord } from '../store/types';
import { button, confirmButton, count, day, el } from '../ui/dom';
import { pageForm } from '../ui/page-form';
import { webAddress } from '../url/address';
import type { Item } from './search';

/** By date, with undated ones first, and then by place in the imported file. */
const inOrder = (a: AnnotationRecord, b: AnnotationRecord) =>
  (a.createdAt ?? 0) - (b.createdAt ?? 0) || (a.original?.place ?? 0) - (b.original?.place ?? 0);

/** The pane that shows, edits and deletes the chosen item. */
export function detailsPane(o: {
  pane: HTMLElement;
  library: Library;
  collections: () => CollectionRecord[];
  /** The page as it is now, or undefined if it is gone. */
  current: (key: string) => Item | undefined;
  /** Called after this pane changed pages. `show` is the page to show next, or null for none. */
  onChanged: (keys: string[], show: string | null) => Promise<void>;
  onClose: () => void;
}) {
  let editing = false;

  async function act(problem: HTMLElement, doing: string, work: () => Promise<{ keys: string[]; show: string | null }>) {
    problem.textContent = '';
    try {
      const { keys, show } = await work();
      await announceChange(keys);
      editing = false;
      await o.onChanged(keys, show);
      refocus();
    } catch (error) {
      problem.textContent = explain(error, doing);
    }
  }

  /** After the user's own action replaced the focused control. Otherwise a keyboard user starts again at the top of the page. */
  function refocus() {
    if (document.activeElement === document.body) o.pane.querySelector<HTMLElement>('button.primary')?.focus();
  }

  const namesOf = (ids: string[]) => o.collections().filter((c) => ids.includes(c.id)).map((c) => c.name).join(', ');

  function quotes(annotations: AnnotationRecord[]): HTMLElement[] {
    const highlights = annotations.filter((a) => a.quote).length;
    const heading = [
      highlights ? count(highlights, 'highlight') : '',
      annotations.length > highlights ? count(annotations.length - highlights, 'page note') : '',
    ].filter(Boolean).join(' and ');
    if (!heading) return [];
    return [
      el('h3', {}, heading),
      el('ul', { class: 'quotes' }, ...[...annotations].sort(inOrder).map((a) =>
        el('li', {},
          a.quote ? el('blockquote', { 'data-color': a.color ?? 'default' }, a.quote) : '',
          a.note ? el('div', { class: 'note' }, a.note) : '',
          el('div', { class: 'soft' }, [day(a.createdAt), namesOf(a.collections)].filter(Boolean).join('. In '))))),
    ];
  }

  /**
   * The page's highlights, which are read now. The rest of the pane does not wait for them, or its buttons would
   * still be those of the page shown before. Only this element can receive them, so a late answer does no harm.
   */
  function highlightsOf(key: string): HTMLElement {
    const box = el('div', { class: 'highlights' }, el('div', { role: 'status', class: 'soft' }, 'Reading highlights...'));
    o.library.annotationsFor(key).then(
      (annotations) => box.replaceChildren(...quotes(annotations)),
      (error: unknown) => box.replaceChildren(el('div', { role: 'alert', class: 'problem' }, explain(error, 'reading the highlights'))),
    );
    return box;
  }

  function show(item: Item | undefined) {
    editing = false;
    if (!item) return o.pane.replaceChildren();
    const { page, highlights } = item;
    const problem = el('div', { role: 'alert', class: 'problem' });
    const link = webAddress(page.url);
    const names = namesOf(page.collections);
    const published = [
      page.authors.length ? `By ${page.authors.join(', ')}` : '',
      page.publication ? `Publication: ${page.publication}` : '',
      page.publishedAt === null ? '' : `Published: ${day(page.publishedAt)}`,
      page.accessedAt === null ? '' : `Accessed: ${day(page.accessedAt)}`,
    ].filter(Boolean);
    const inInbox = page.inbox === 1;

    o.pane.replaceChildren(
      el('h2', {}, page.title || page.url),
      link ? el('a', { class: 'link', href: link, target: '_blank', rel: 'noopener noreferrer' }, page.url) : el('span', { class: 'link' }, page.url),
      el('div', { class: 'soft' }, `Saved: ${day(page.savedAt)}. ${page.private ? 'Private' : 'Not private'}. ${inInbox ? 'In your inbox' : 'Read'}.`),
      ...published.map((line) => el('div', { class: 'soft' }, line)),
      names ? el('div', { class: 'soft' }, `In ${names}`) : '',
      page.tags.length ? el('div', { class: 'row' }, ...page.tags.map((t) => el('span', { class: 'chip' }, t))) : '',
      page.description ? el('p', {}, page.description) : '',
      el('div', { class: 'row' },
        button(inInbox ? 'Mark as read' : 'Move to inbox', () => void act(problem, 'changing the page', async () => {
          await o.library.editPage(page.key, { inbox: inInbox ? 0 : 1 });
          return { keys: [page.key], show: page.key };
        }), 'primary'),
        link ? el('a', { class: 'button', href: link, target: '_blank', rel: 'noopener noreferrer' }, 'Open page') : '',
        button('Edit', () => void edit(item))),
      problem,
      highlights.count ? highlightsOf(page.key) : '',
      el('div', { class: 'row' },
        confirmButton('Delete', highlights.count ? `Delete this page and its ${count(highlights.count, 'highlight or note', 'highlights and notes')}?` : 'Delete this page?', 'Delete',
          () => void act(problem, 'deleting the page', async () => {
            await o.library.deletePage(page.key);
            return { keys: [page.key], show: null };
          })),
        button('Close', o.onClose, 'quiet')),
    );
    o.pane.scrollTop = 0;
  }

  async function edit(item: Item) {
    editing = true;
    const { page } = item;
    const form = await pageForm(o.library, page);
    // Another page was chosen while the form was being made.
    if (!editing) return;
    const problem = el('div', { role: 'alert', class: 'problem' });
    o.pane.replaceChildren(
      el('h2', {}, 'Edit details'), form.node, problem,
      el('div', { class: 'row' },
        button('Save changes', () => void act(problem, 'saving your changes', async () => {
          const key = await o.library.editPage(page.key, await form.changes());
          return { keys: [page.key, key], show: key };
        }), 'primary'),
        button('Cancel', () => {
          // It may have been changed, moved or deleted elsewhere while the form was open.
          const now = o.current(page.key);
          if (!now) return o.onClose();
          show(now);
          refocus();
        })),
    );
    form.node.querySelector('input')?.focus();
  }

  return { show, isEditing: () => editing };
}
