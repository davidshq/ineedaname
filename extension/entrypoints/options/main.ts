import { toBookmarksHtml } from '../../src/backup/bookmarks-html';
import { BACKUP_FOLDER } from '../../src/backup/run';
import { KEEP_AUTOMATIC } from '../../src/backup/schedule';
import { explain } from '../../src/errors';
import { importPanel } from '../../src/library/import-panel';
import { restorePanel } from '../../src/library/restore-panel';
import type { Message } from '../../src/messages';
import { Library } from '../../src/store/library';
import type { Settings } from '../../src/store/types';
import { backupStatus } from '../../src/ui/backup-status';
import { button, count, el, required } from '../../src/ui/dom';

const library = new Library();
const main = required<HTMLElement>('#main');
const backup = backupStatus(library);
const boxes = new Map<keyof Settings, HTMLInputElement>();
const problem = el('div', { role: 'alert', class: 'problem' });

function setting(name: keyof Settings, label: string) {
  const box = el('input', { type: 'checkbox' });
  boxes.set(name, box);
  box.addEventListener('change', () => {
    library.updateSettings({ [name]: box.checked }).catch(async (error: unknown) => {
      problem.textContent = explain(error, 'saving the setting');
      await refresh();
    });
  });
  return el('label', { class: 'check' }, box, label);
}

async function refresh() {
  const settings = await library.settings();
  for (const [name, box] of boxes) box.checked = settings[name];
  await backup.refresh();
}

const section = (title: string, content: HTMLElement) => el('section', {}, el('h2', {}, title), content);

async function exportBookmarks(status: HTMLElement) {
  try {
    const { pages } = await library.loadList();
    const url = URL.createObjectURL(new Blob([toBookmarksHtml(pages)], { type: 'text/html' }));
    el('a', { href: url, download: `bookmarks-${new Date().toISOString().slice(0, 10)}.html` }).click();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    status.textContent = `Exported ${count(pages.length, 'bookmark')}.`;
  } catch (error) {
    status.textContent = explain(error, 'exporting your bookmarks');
  }
}

const exported = el('div', { role: 'status', class: 'soft' });
const refreshSoon = () => void refresh();

main.append(
  el('header', {}, el('h1', {}, 'Settings'), el('a', { href: '/library.html' }, 'Back to library')),
  problem,
  section('Saving', el('div', {}, setting('privateByDefault', 'Make new saves private'))),
  section('Backup', el('div', {},
    backup.alert,
    setting('autoBackup', 'Back up once a day when something has changed'),
    backup.status,
    el('p', {}, `Backups are saved in the ${BACKUP_FOLDER} folder inside your download folder. The ${KEEP_AUTOMATIC} newest automatic ones are kept. Backups you make yourself are never deleted.`),
    el('p', {}, el('strong', {}, 'Backups are not encrypted.'), ' They include your private pages, highlights and notes, so keep them somewhere only you can open.'),
    el('p', {}, el('strong', {}, 'Removing this extension deletes your library.'), ' Make a backup first, and check that you can find the file.'))),
  section('Restore', restorePanel(library, refreshSoon)),
  section('Import', importPanel(library, refreshSoon)),
  section('Export', el('div', {},
    el('p', {}, 'Save your pages as a standard bookmark file that browsers and other bookmark tools can import. It does not include collections, highlights or notes, so it is not a backup.'),
    button('Export bookmarks', () => void exportBookmarks(exported)), exported)),
);
browser.runtime.onMessage.addListener((message: Message) => {
  if (message.type === 'library-changed') void refresh();
  return false;
});
void refresh();
