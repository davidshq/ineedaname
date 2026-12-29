import { UserError, explain } from '../errors';
import { planImport, type ImportFile, type ImportPlan } from '../import/plan';
import { readImportFile } from '../import/read';
import { announceChange } from '../messages';
import { LibraryChangedError, changesNothing, type Library } from '../store/library';
import { button, count, el, newId } from '../ui/dom';

const lines = (...items: (string | false)[]) => el('ul', {}, ...items.filter((i) => i !== false).map((i) => el('li', {}, i)));

const withHighlights = (entries: { annotations: number }[]) => {
  const lost = entries.reduce((n, e) => n + e.annotations, 0);
  return lost ? `, with ${count(lost, 'highlight or note', 'highlights and notes')}` : '';
};
const nameOf = ({ title, url }: { title: string; url: string }) => `${title || 'Untitled'}${url ? ` (${url.slice(0, 200)})` : ''}`;

function skippedList({ skipped }: ImportPlan) {
  if (!skipped.length) return '';
  return el('details', {},
    el('summary', {}, `${count(skipped.length, 'entry', 'entries')} can't be imported${withHighlights(skipped)}`),
    lines(...skipped.map((s) => `${s.reason}: ${nameOf(s)}`)));
}

function removedList({ removed }: ImportPlan) {
  if (!removed.length) return '';
  return el('details', {},
    el('summary', {}, `${count(removed.length, 'entry', 'entries')} left out because you deleted the page or changed its address${withHighlights(removed)}`),
    el('p', {}, 'To bring a deleted page back, save it again yourself. Importing this file after that adds its details and highlights.'),
    lines(...removed.map(nameOf)));
}

const removedLine = ({ counts }: ImportPlan) =>
  counts.removedHighlights > 0 && `${count(counts.removedHighlights, 'highlight or note', 'highlights and notes')} left out because you removed ${counts.removedHighlights === 1 ? 'it' : 'them'}`;

/** How many known highlights gain each. */
const gainingHighlights = ({ changedAnnotations }: ImportPlan) => ({
  collections: changedAnnotations.filter((a) => a.changes.collections).length,
  note: changedAnnotations.filter((a) => a.changes.note).length,
});

/** Names what the file has that the library does not take, so that nothing is lost without a word. */
function leftOutList({ leftOut }: ImportPlan) {
  if (!leftOut.length) return '';
  return el('div', {},
    el('p', {}, 'This file also has information that is not imported. Keep the file if you may want it:'),
    lines(...leftOut.map((l) => `${l.what} (${count(l.count, l.from)})`)));
}

/** Choose a file, see what it would do, then import it. */
export function importPanel(library: Library, onDone: () => void) {
  const file = el('input', { id: newId('import'), type: 'file', accept: '.html,.htm,.json' });
  const status = el('div', { role: 'status', class: 'soft' });
  const problem = el('div', { role: 'alert', class: 'problem' });
  const panel = el('div', { class: 'panel', hidden: true });

  const reset = () => {
    panel.hidden = true;
    panel.replaceChildren();
    file.value = '';
  };

  async function preview(source: ImportFile, note = '') {
    const [data, settings] = await Promise.all([library.load(), library.settings()]);
    const plan = planImport(source, data, settings.privateByDefault);
    const { counts: c } = plan;
    const gaining = gainingHighlights(plan);
    const nothing = changesNothing(plan);
    const nothingNew = plan.removed.length || c.removedHighlights ? 'There is nothing to add from this file' : 'Everything in this file is already in your library';
    status.textContent = '';
    panel.hidden = false;
    panel.replaceChildren(
      el('h3', {}, nothing ? nothingNew : 'This is what will be added'),
      note,
      lines(
        `${count(c.newPages, 'new page')}`,
        c.newAnnotations > 0 && `${count(c.newAnnotations, 'new highlight or note', 'new highlights and notes')}`,
        plan.newCollections.length > 0 && count(plan.newCollections.length, 'new collection'),
        plan.changedCollections.length > 0 && `${count(plan.changedCollections.length, 'collection')} moving inside another`,
        gaining.collections > 0 && `${count(gaining.collections, 'highlight')} gaining collections`,
        gaining.note > 0 && `${count(gaining.note, 'highlight')} gaining a note`,
        c.matched > 0 && `${count(c.matched, 'page')} already in your library, ${c.changed.toLocaleString()} of them gaining tags, dates or other details`,
        c.repeats > 0 && `${count(c.repeats, 'entry', 'entries')} repeating a page in the same file, which will be combined`,
        c.toInbox > 0 && `${count(c.toInbox, 'page')} going to your inbox, because the file marks them to read later`,
        removedLine(plan),
      ),
      skippedList(plan),
      removedList(plan),
      leftOutList(plan),
      nothing ? '' : el('p', { class: 'soft' }, `${c.toInbox ? 'All other' : 'Imported'} pages go straight to your library, not to your inbox.`),
      el('div', { class: 'row' },
        nothing ? '' : button('Import', () => void run(source, plan), 'primary'),
        button(nothing ? 'Close' : 'Cancel', () => { reset(); if (!nothing) status.textContent = 'Import cancelled. Nothing was changed.'; })),
    );
  }

  async function run(source: ImportFile, plan: ImportPlan) {
    panel.querySelectorAll('button').forEach((b) => (b.disabled = true));
    file.disabled = true;
    problem.textContent = '';
    status.textContent = 'Importing...';
    try {
      await library.applyImport(plan);
      const { counts: c } = plan;
      const { note } = gainingHighlights(plan);
      reset();
      status.textContent = 'Import finished.';
      panel.hidden = false;
      panel.replaceChildren(el('h3', {}, 'Import finished'), lines(
        `Added ${count(c.newPages, 'page')} and ${count(c.newAnnotations, 'highlight or note', 'highlights and notes')}`,
        `Combined ${count(c.repeats + c.changed, 'entry', 'entries')} with pages already there`,
        note > 0 && `Added a note to ${count(note, 'highlight')} already there`,
        c.toInbox > 0 && `Put ${count(c.toInbox, 'page')} in your inbox`,
        removedLine(plan),
        `Skipped ${count(plan.skipped.length, 'entry', 'entries')}`,
      ), skippedList(plan), removedList(plan), leftOutList(plan), el('div', { class: 'row' }, el('a', { class: 'button', href: '/library.html' }, 'Open library')));
      await announceChange(null);
      onDone();
    } catch (error) {
      status.textContent = '';
      if (error instanceof LibraryChangedError) {
        await preview(source, 'Your library changed, so this has been worked out again. Nothing has been imported yet.');
        return;
      }
      panel.querySelectorAll('button').forEach((b) => (b.disabled = false));
      problem.textContent = `${explain(error, 'importing')} Your library is as it was before.`;
    } finally {
      file.disabled = false;
    }
  }

  file.addEventListener('change', () => {
    const chosen = file.files?.[0];
    if (!chosen) return;
    problem.textContent = '';
    panel.hidden = true;
    status.textContent = `Reading ${chosen.name}...`;
    // One file at a time, or a slow one could replace the preview of a file chosen after it.
    file.disabled = true;
    readImportFile(chosen)
      .then((source) => {
        if (!source.entries.length) throw new UserError('There are no bookmarks in that file.');
        return preview(source);
      })
      .catch((error: unknown) => {
        reset();
        status.textContent = '';
        problem.textContent = explain(error, 'reading the file');
      })
      .finally(() => { file.disabled = false; });
  });

  return el('div', {},
    el('p', {}, "Bring in a bookmark file from Diigo or a browser (.html), library.json from Memex 1, or diigo-import.json from the Diigo script. You'll see what will be added before anything changes."),
    el('div', { class: 'field' }, el('label', { for: file.id }, 'File to import'), file), status, problem, panel);
}
