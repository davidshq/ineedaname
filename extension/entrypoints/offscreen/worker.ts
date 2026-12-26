import { buildBackup, type BuildReply } from '../../src/backup/build';
import { explain } from '../../src/errors';
import { Library } from '../../src/store/library';

// All extension pages share one thread, so building a backup there would stop the library page. This has its own.
buildBackup(new Library(), Date.now())
  .catch((error: unknown) => ({ error: explain(error, 'making the backup') }))
  .then((reply: BuildReply) => postMessage(reply));
