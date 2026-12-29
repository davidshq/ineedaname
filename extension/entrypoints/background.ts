import { BackupRunner } from '../src/backup/run';
import { UserError } from '../src/errors';
import { answerPage, readPageMessage, type TabMessage } from '../src/highlight/messages';
import { iconImages } from '../src/indicator/icon';
import { refreshTab, type IndicatorDeps } from '../src/indicator/refresh';
import { announceChange, requestBuild, type Message } from '../src/messages';
import { Library } from '../src/store/library';
import { archivedAddress } from '../src/url/archive';
import { normalizeUrl } from '../src/url/normalize';
import { blockedBy } from '../src/url/site';
import { noteArrival, noteStart } from '../src/visits/visits';

const CHECK_BACKUP = 'check-backup';

export default defineBackground(() => {
  // Chrome stops this worker when it is idle. Nothing that must last is kept
  // here, and every listener is registered before the first await.
  const library = new Library();

  const indicator: IndicatorDeps = {
    library,
    async tabUrl(tabId) {
      try {
        return (await browser.tabs.get(tabId)).url ?? '';
      } catch {
        return null; // The tab has closed.
      }
    },
    async show(tabId, saved) {
      const title = saved ? 'Saved in your library' : 'Save this page';
      try {
        await Promise.all([
          browser.action.setTitle({ tabId, title }),
          browser.action.setIcon({ tabId, imageData: iconImages(saved) }),
        ]);
      } catch (error) {
        console.debug(`Could not update the icon for tab ${tabId}, probably because it closed`, error);
      }
    },
  };

  const backups = new BackupRunner({
    library,
    downloads: {
      download: (o) => chrome.downloads.download(o),
      search: (o) => chrome.downloads.search(o),
      cancel: (id) => chrome.downloads.cancel(id),
      removeFile: (id) => chrome.downloads.removeFile(id),
      erase: (o) => chrome.downloads.erase(o),
    },
    // Workers cannot make the object URL that a download needs, so a hidden page builds the file.
    async build() {
      await closeOffscreen();
      await chrome.offscreen.createDocument({
        url: 'offscreen.html',
        reasons: [chrome.offscreen.Reason.BLOBS],
        justification: 'Builds the backup file that is saved to the download folder.',
      });
      const built = await requestBuild();
      if ('error' in built) throw new UserError(built.error);
      return built;
    },
    release: closeOffscreen,
    now: Date.now,
    wait: (ms) => new Promise((done) => setTimeout(done, ms)),
  });

  async function closeOffscreen(): Promise<void> {
    if (await chrome.offscreen.hasDocument()) await chrome.offscreen.closeDocument();
  }

  async function refreshAllTabs(): Promise<void> {
    const tabs = await browser.tabs.query({});
    await Promise.all(tabs.map((t) => (t.id === undefined ? undefined : refreshTab(indicator, t.id))));
  }

  async function tell(tabId: number, message: TabMessage): Promise<void> {
    try {
      await browser.tabs.sendMessage(tabId, message);
    } catch (error) {
      console.debug(`Tab ${tabId} has no script to tell, as on browser pages or in tabs opened before an update`, error);
    }
  }

  /** Has the open tabs that these addresses belong to ask for their highlights again. */
  async function tellTabs(concerned: (address: string) => boolean): Promise<void> {
    const tabs = await browser.tabs.query({ url: ['http://*/*', 'https://*/*'] });
    await Promise.all(tabs.map((t) => (t.id === undefined || !concerned(t.url ?? '') ? undefined : tell(t.id, { type: 'look-again' }))));
  }

  /** Tells the tabs that show these pages, also those at an address that a saved one leads to, and archived copies. */
  async function tellPages(keys: string[] | null): Promise<void> {
    // A page that was deleted or got another address no longer says which tabs showed it.
    if (keys === null || (await Promise.all(keys.map((key) => library.getPage(key)))).includes(undefined)) return tellTabs(() => true);
    const visits = await Promise.all(keys.map((key) => library.visit(key)));
    const wanted = new Set([...keys, ...visits.flatMap((v) => v?.leadsTo ?? [])]);
    await tellTabs((address) => [address, archivedAddress(address) ?? ''].some((a) => wanted.has(normalizeUrl(a) ?? '')));
  }

  /**
   * What is still being stored about the way of each tab. A page asks for its highlights right after it arrives, so its
   * answer waits for this. Nothing is lost if the worker stops: then nothing is being stored.
   */
  const ways = new Map<number, Promise<void>>();
  function onItsWay(tabId: number, work: () => Promise<void>): void {
    const next = (ways.get(tabId) ?? Promise.resolve()).then(work)
      .catch((error: unknown) => console.warn(`Could not store where tab ${tabId} came from`, error))
      .finally(() => { if (ways.get(tabId) === next) ways.delete(tabId); });
    ways.set(tabId, next);
  }

  async function start(): Promise<void> {
    await browser.alarms.create(CHECK_BACKUP, { periodInMinutes: 60, delayInMinutes: 1 });
    await refreshAllTabs();
    await backups.runIfDue();
  }

  browser.runtime.onInstalled.addListener(() => void start());
  browser.runtime.onStartup.addListener(() => {
    library.forgetArrivals().catch((error: unknown) => console.warn('Could not forget where tabs came from', error));
    void start();
  });
  browser.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name === CHECK_BACKUP) void backups.runIfDue();
  });

  browser.tabs.onActivated.addListener(({ tabId }) => void refreshTab(indicator, tabId));
  // Also fires when a site changes its address without loading a page.
  browser.tabs.onUpdated.addListener((tabId, change) => {
    if (change.url !== undefined || change.status !== undefined) void refreshTab(indicator, tabId);
    // While a page loads there may be no script yet. It asks by itself when it starts.
    if (change.url !== undefined) void tell(tabId, { type: 'look-again' });
  });

  // The page itself, not one in a frame or one that Chrome loads ahead.
  const isPage = (d: { frameId: number; documentLifecycle?: string }) => d.frameId === 0 && d.documentLifecycle !== 'prerender';
  chrome.webNavigation.onBeforeNavigate.addListener((d) => {
    if (isPage(d)) onItsWay(d.tabId, () => noteStart(library, d.tabId, d.url));
  });
  chrome.webNavigation.onCommitted.addListener((d) => {
    if (isPage(d)) onItsWay(d.tabId, () => noteArrival(library, d.tabId, d.url, d.transitionQualifiers.includes('server_redirect'), Date.now()));
  });
  browser.tabs.onRemoved.addListener((tabId) => onItsWay(tabId, () => library.setArrival(tabId, null)));

  browser.commands.onCommand.addListener((command, tab) => {
    if (tab?.id !== undefined && (command === 'highlight-selection' || command === 'open-panel')) void tell(tab.id, { type: command });
  });

  browser.runtime.onMessage.addListener((raw: unknown, sender, reply) => {
    if (!sender.url?.startsWith(browser.runtime.getURL('/'))) {
      const { tab, frameId } = sender;
      const asked = readPageMessage(raw);
      if (!asked || frameId !== 0 || !tab?.url) return false;
      const { id, url, title = '' } = tab;
      const changed = (...keys: string[]) => {
        // A message from here does not reach this worker, so it does its own part itself.
        void Promise.all([refreshAllTabs(), tellPages(keys), id === undefined ? undefined : tell(id, { type: 'look-again' }), announceChange(keys)]);
      };
      const before = id === undefined ? undefined : ways.get(id);
      void Promise.resolve(before).then(() => answerPage(library, asked, { id, url, title }, changed)).then(reply);
      return true;
    }
    const message = raw as Message;
    if (message.type === 'library-changed') {
      // Nobody waits for the pages, as one that hangs would then hold up whoever announced the change.
      void tellPages(message.keys);
      void refreshAllTabs().finally(() => reply());
      return true;
    }
    if (message.type === 'sites-changed') {
      void tellTabs((address) => blockedBy(address, message.sites).length > 0);
      return false;
    }
    if (message.type === 'back-up') {
      void backups.run(message.kind).then(reply);
      return true;
    }
    return false;
  });
});
