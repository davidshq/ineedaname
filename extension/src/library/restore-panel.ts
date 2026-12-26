import { openBackup, type OpenedBackup } from '../backup/format';
import { explain } from '../errors';
import { announceChange, requestBackup } from '../messages';
import { LibraryChangedError, type Library } from '../store/library';
import { button, count, dayAndTime, el, newId } from '../ui/dom';

const describe = (c: OpenedBackup['counts']) =>
  `${count(c.pages, 'page')}, ${count(c.annotations, 'highlight or note', 'highlights and notes')} and ${count(c.collections, 'collection')}`;

/** Choose a backup, check it, then replace the library with it. */
export function restorePanel(library: Library, onDone: () => void) {
  const file = el('input', { id: newId('restore'), type: 'file', accept: '.gz,.jsonl' });
  const status = el('div', { role: 'status', class: 'soft' });
  const problem = el('div', { role: 'alert', class: 'problem' });
  const panel = el('div', { class: 'panel', hidden: true });

  const reset = () => {
    panel.hidden = true;
    panel.replaceChildren();
    file.value = '';
  };

  async function ask(backup: OpenedBackup) {
    const { pages, searchText, collections, change } = await library.loadList();
    const now = { pages: pages.length, annotations: searchText.reduce((n, row) => n + row.count, 0), collections: collections.length };
    const isEmpty = !now.pages && !now.annotations && !now.collections;
    status.textContent = '';
    panel.hidden = false;
    panel.replaceChildren(
      el('h3', {}, `Backup from ${dayAndTime(backup.createdAt)}`),
      el('p', {}, `It holds ${describe(backup.counts)}.`),
      isEmpty ? '' : el('p', {}, `Restoring replaces your library, which holds ${describe(now)}. It will be backed up first.`),
      el('div', { class: 'row' },
        button(isEmpty ? 'Restore' : 'Back up and replace my library', () => void run(backup, isEmpty, change), 'primary'),
        button('Cancel', () => { reset(); status.textContent = 'Restore cancelled. Nothing was changed.'; })),
    );
  }

  /** `basedOn` is the change counter when the user was asked, so a page saved since then is never lost. */
  async function run(backup: OpenedBackup, isEmpty: boolean, basedOn: number) {
    panel.querySelectorAll('button').forEach((b) => (b.disabled = true));
    file.disabled = true;
    problem.textContent = '';
    try {
      if (!isEmpty) {
        status.textContent = 'Backing up your current library...';
        const saved = await requestBackup('before-restore');
        if (!saved.ok) {
          reset();
          status.textContent = '';
          problem.textContent = `Nothing was restored, because your current library couldn't be backed up first. ${saved.error}`;
          onDone();
          return;
        }
      }
      status.textContent = 'Restoring...';
      await library.replaceAll(backup.data, basedOn);
      reset();
      status.textContent = `Restored ${describe(backup.counts)}.`;
      await announceChange(null);
      onDone();
    } catch (error) {
      reset();
      status.textContent = '';
      problem.textContent = error instanceof LibraryChangedError
        ? 'Nothing was restored, because your library changed after you chose the backup. Choose the file again.'
        : `${explain(error, 'restoring')} Your library is as it was before.`;
    } finally {
      file.disabled = false;
    }
  }

  file.addEventListener('change', () => {
    const chosen = file.files?.[0];
    if (!chosen) return;
    problem.textContent = '';
    panel.hidden = true;
    status.textContent = 'Checking the backup...';
    // One file at a time, or a slow one could replace the question about a file chosen after it.
    file.disabled = true;
    openBackup(chosen).then(ask).catch((error: unknown) => {
      reset();
      status.textContent = '';
      problem.textContent = `${explain(error, 'checking the backup')} Your library was not changed.`;
    }).finally(() => { file.disabled = false; });
  });

  return el('div', {}, el('div', { class: 'field' }, el('label', { for: file.id }, 'Backup file to restore'), file), status, problem, panel);
}
