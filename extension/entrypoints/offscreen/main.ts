import type { BuildReply } from '../../src/backup/build';
import type { BuiltBackup } from '../../src/backup/run';
import { explain } from '../../src/errors';
import type { Message } from '../../src/messages';

async function build(): Promise<BuiltBackup | { error: string }> {
  const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  try {
    const built = await new Promise<BuildReply>((done, fail) => {
      worker.onmessage = ({ data }: MessageEvent<BuildReply>) => done(data);
      worker.onerror = (event) => fail(new Error(`The backup worker failed: ${event.message}`, { cause: event.error }));
    });
    if ('error' in built) return built;
    // Made here, as an address made in the worker would end with it. Freed when the service worker closes this page.
    return { url: URL.createObjectURL(built.file), size: built.file.size, change: built.change };
  } finally {
    worker.terminate();
  }
}

browser.runtime.onMessage.addListener((message: Message, _sender, reply) => {
  if (message.type !== 'build-backup') return false;
  build().then(reply, (error: unknown) => reply({ error: explain(error, 'making the backup') }));
  return true;
});
