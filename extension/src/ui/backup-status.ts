import { backupWarning } from '../backup/schedule';
import { explain } from '../errors';
import { requestBackup } from '../messages';
import type { Library } from '../store/library';
import { button, dayAndTime, el } from './dom';

/** When the last backup was made, a warning if there is a problem, and Back up now. */
export function backupStatus(library: Library) {
  const alert = el('div', { role: 'alert', class: 'warning', hidden: true });
  const text = el('div', { role: 'status', class: 'soft' });
  let running = false;

  const run = async () => {
    if (running) return;
    running = true;
    now.disabled = true;
    text.textContent = 'Backing up...';
    try {
      await requestBackup('manual');
    } catch (error) {
      // The worker records its own failures, but here it stopped before it could. Recorded, so that refresh shows it.
      await library.recordBackupFailure(explain(error, 'making the backup'));
    } finally {
      running = false;
      now.disabled = false;
      await refresh();
    }
  };
  const now = button('Back up now', () => void run());

  async function refresh() {
    if (running) return;
    const [status, unsavedSince] = await Promise.all([library.backupStatus(), library.unsavedSince()]);
    text.textContent = status.lastSuccessAt === null ? 'No backup yet.' : `Last backup: ${dayAndTime(status.lastSuccessAt)}`;
    const warning = backupWarning({ status, unsavedSince, now: Date.now() });
    alert.hidden = warning === null;
    if (warning === null) alert.replaceChildren();
    else {
      alert.replaceChildren(
        el('span', {}, warning.kind === 'failed'
          ? `The last backup didn't work. ${warning.reason}`
          : `Changes made since ${dayAndTime(warning.since)} are not in any backup.`),
        button('Try a backup now', () => void run()),
      );
    }
  }
  return { alert, status: el('div', { class: 'backup-status' }, text, now), refresh };
}
