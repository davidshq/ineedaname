import { writeBackup } from '../../src/backup/format';
import type { BuiltBackup } from '../../src/backup/run';
import { explain } from '../../src/errors';
import type { Message } from '../../src/messages';
import { Library } from '../../src/store/library';

async function build(): Promise<BuiltBackup> {
  const { change, ...data } = await new Library().snapshot();
  const file = await writeBackup(data, Date.now());
  // Freed when the worker closes this page.
  return { url: URL.createObjectURL(file), size: file.size, change };
}

browser.runtime.onMessage.addListener((message: Message, _sender, reply) => {
  if (message.type !== 'build-backup') return false;
  build().then(reply, (error: unknown) => reply({ error: explain(error, 'making the backup') }));
  return true;
});
