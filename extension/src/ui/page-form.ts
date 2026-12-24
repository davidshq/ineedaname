import { same, type Library } from '../store/library';
import type { CollectionRecord, EnteredFields } from '../store/types';
import { el, newId } from './dom';
import { tokenField } from './token-field';

export interface PageForm {
  node: HTMLElement;
  /** What was entered. Creates any new collection that was named. */
  read(): Promise<EnteredFields>;
  /** Only what the user changed, so that changes made elsewhere while the form was open are kept. */
  changes(): Promise<Partial<EnteredFields>>;
  /** Shows a problem with the address beside its field. */
  addressProblem(message: string | null): void;
}

function field(label: string, control: HTMLInputElement | HTMLTextAreaElement, ...after: HTMLElement[]) {
  return el('div', { class: 'field' }, el('label', { for: control.id }, label), control, ...after);
}

/** The details of a page, for saving or editing it. Used by the popup and the library. */
export async function pageForm(library: Library, initial: EnteredFields): Promise<PageForm> {
  const [tagCounts, collections] = await Promise.all([library.tagCounts(), library.listCollections()]);
  const known = tagCounts.map(([label, count]) => ({ label, count }));
  const nameOf = (id: string) => collections.find((c: CollectionRecord) => c.id === id)?.name;

  const title = el('input', { id: newId('title'), type: 'text', value: initial.title });
  const problem = el('div', { id: newId('problem'), class: 'problem', role: 'alert' });
  const url = el('input', { id: newId('url'), type: 'url', value: initial.url, 'aria-describedby': problem.id });
  const description = el('textarea', { id: newId('description'), rows: 2 }, initial.description);
  const isPrivate = el('input', { id: newId('private'), type: 'checkbox', checked: initial.private });
  const tags = tokenField({ label: 'Tags', values: initial.tags, options: () => known, allowNew: true });
  const inCollections = tokenField({
    label: 'Collections',
    values: initial.collections.map(nameOf).filter((n) => n !== undefined),
    options: () => collections.map((c) => ({ label: c.name })),
    allowNew: true,
  });

  /** Collections by name. */
  const entered = () => ({
    title: title.value, url: url.value, description: description.value, tags: tags.values(), collections: inCollections.values(), private: isPrivate.checked,
  });
  const atStart = entered();
  const idsOf = async (names: string[]) => {
    const ids: string[] = [];
    for (const name of names) ids.push(await library.createCollection(name));
    return ids;
  };

  return {
    node: el('div', { class: 'page-form' },
      field('Title', title), field('URL', url, problem), tags.node, inCollections.node, field('Description', description),
      el('label', { class: 'check' }, isPrivate, 'Private')),
    async read() {
      const now = entered();
      return { ...now, collections: await idsOf(now.collections) };
    },
    async changes() {
      const now = entered();
      const { collections: names, ...changed }: Partial<typeof now> = Object.fromEntries(
        Object.entries(now).filter(([field, value]) => !same(value, atStart[field as keyof typeof now])),
      );
      return names ? { ...changed, collections: await idsOf(names) } : changed;
    },
    addressProblem(message) {
      problem.textContent = message ?? '';
      url.setAttribute('aria-invalid', String(message !== null));
      if (message !== null) url.focus();
    },
  };
}
