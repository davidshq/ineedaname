import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { Library } from '../store/library';
import { noteArrival, noteLook, noteStart, pageForTab } from './visits';

const OLD = 'https://old.example.com/story';
const NEW = 'https://new.example.com/story';
const COPY = `https://web.archive.org/web/20140503000000/${OLD}`;
const KEY = 'old.example.com/story';
const TAB = 7;
const at = (url: string, id: number | undefined = TAB) => ({ id, url });

let n = 0;
let now: number;
let library: Library;

beforeEach(async () => {
  now = 1_800_000_000_000;
  library = new Library(`visits-${n++}`, () => now);
  await save(OLD, 2);
});

async function save(url: string, highlights: number) {
  await library.savePage({ url, title: 'Saved', description: '', tags: [], collections: [], private: true });
  for (let i = 0; i < highlights; i++) await library.addHighlight({ url, title: '', quote: `Words ${i}`, selector: [{ type: 'TextQuoteSelector', exact: `Words ${i}`, prefix: '', suffix: '' }, { type: 'TextPositionSelector', start: i, end: i + 7 }] });
}

/** A tab opens an address, and the site sends it on. */
async function redirect(from = OLD, to = NEW, tab = TAB) {
  await noteStart(library, tab, from);
  await noteArrival(library, tab, to, true, now);
}
const look = (url: string, found: number, status: number | null = null, finished = true, id: number | undefined = TAB) =>
  noteLook(library, at(url, id), { status, found, finished });
const stand = async (url: string, id: number | undefined = TAB) => {
  const s = await pageForTab(library, at(url, id));
  return s && [s.page.key, s.as, s.sure];
};

describe('the saved page that a tab stands for', () => {
  it('is the one at its own address, also when another leads there', async () => {
    await save(NEW, 0);
    await redirect();
    expect(await stand(NEW)).toEqual(['new.example.com/story', 'itself', true]);
  });

  it('is the original of an archived copy', async () => {
    expect(await stand(COPY)).toEqual([KEY, 'copy', true]);
    expect(await stand('https://web.archive.org/web/20140503000000/https://other.example.com/')).toBeNull();
  });

  it('is the one that led here just now, unsure until a highlight is found', async () => {
    await redirect();
    expect(await stand(NEW)).toEqual([KEY, 'moved', false]);
    expect(await stand(NEW, 8)).toBeNull();
    await look(NEW, 1);
    expect(await stand(NEW)).toEqual([KEY, 'moved', true]);
    expect(await stand(NEW, 8)).toEqual([KEY, 'moved', true]);
    expect(await stand(NEW, undefined)).toEqual([KEY, 'moved', true]);
  });

  it('is nothing on a later visit where no highlight was found', async () => {
    await redirect();
    await look(NEW, 0);
    await noteStart(library, TAB, NEW);
    expect(await stand(NEW)).toBeNull();
  });

  it('is the latest of several that led here', async () => {
    await save('https://second.example.com/', 1);
    await redirect();
    await look(NEW, 1);
    now += 1000;
    await redirect('https://second.example.com/');
    await look(NEW, 1);
    expect(await stand(NEW, 8)).toEqual(['second.example.com', 'moved', true]);
  });

  it('is nothing once the user said that it is another page, also after the next redirect', async () => {
    await redirect();
    await look(NEW, 1);
    await library.updateVisit(KEY, (known) => (known ? { ...known, dismissed: true } : null));
    expect(await stand(NEW)).toBeNull();
    await redirect();
    expect(await stand(NEW)).toBeNull();
    await redirect(OLD, 'https://third.example.com/');
    expect(await stand('https://third.example.com/')).toEqual([KEY, 'moved', false]);
  });

  it('is nothing when the saved address is on a blocked site', async () => {
    await redirect();
    await look(NEW, 1);
    await library.blockSite('old.example.com');
    expect(await stand(NEW)).toBeNull();
    expect(await stand(NEW, 8)).toBeNull();
    expect(await stand(COPY)).toBeNull();
  });
});

describe('the way of a tab', () => {
  const nothingKept = async () => {
    expect(await library.arrival(TAB)).toBeNull();
    expect(await library.visit(KEY)).toBeUndefined();
  };

  it('is stored when the site redirects a saved address', async () => {
    await redirect();
    expect(await library.visit(KEY)).toEqual({ key: KEY, at: now, state: 'moved', status: null, leadsTo: 'new.example.com/story', address: NEW, found: 0, dismissed: false });
  });

  it('leaves no trace for an address that is not saved', async () => {
    await redirect('https://unsaved.example.com/');
    await nothingKept();
  });

  it('is forgotten without a redirect, at the same address, or after too long', async () => {
    await noteStart(library, TAB, OLD);
    await noteArrival(library, TAB, NEW, false, now);
    await nothingKept();
    await redirect(OLD, `${OLD}#part`);
    await nothingKept();
    await noteStart(library, TAB, OLD);
    await noteArrival(library, TAB, NEW, true, now + 60_000);
    await nothingKept();
  });

  it.each(['old.example.com', 'new.example.com'])('is not stored when %s is blocked', async (site) => {
    await library.blockSite(site);
    await redirect();
    await nothingKept();
  });

  it('keeps where the highlights were found over a detour, unless that is where it is gone', async () => {
    await redirect();
    await look(NEW, 2);
    await redirect(OLD, 'https://new.example.com/sign-in');
    await look('https://new.example.com/sign-in', 0);
    expect(await library.visit(KEY)).toMatchObject({ leadsTo: 'new.example.com/story', found: 2 });
    await look('https://new.example.com/sign-in', 0, 404);
    expect(await library.visit(KEY)).toMatchObject({ state: 'gone', leadsTo: 'new.example.com/sign-in', found: 0 });
  });
});

describe('a visit that fails or finds nothing', () => {
  beforeEach(async () => {
    await redirect();
    await look(NEW, 1);
  });

  it.each([[NEW, 503], [NEW, null], [OLD, 503], [OLD, 404], [OLD, null]] as const)('at %s with status %s does not undo that the page moved', async (url, status) => {
    await noteStart(library, TAB, url);
    await look(url, 0, status);
    expect(await stand(NEW, 8)).toEqual([KEY, 'moved', true]);
  });

  it.each([503, null])('at the saved address with status %s does not undo "Not the same page"', async (status) => {
    await library.updateVisit(KEY, (known) => (known ? { ...known, dismissed: true } : null));
    await noteStart(library, TAB, OLD);
    await look(OLD, 0, status);
    expect(await library.visit(KEY)).toMatchObject({ state: status ? 'refused' : 'none-found' });
    await redirect();
    expect(await stand(NEW)).toBeNull();
  });
});

describe('what a visit found', () => {
  it.each([[404, 'gone'], [410, 'gone'], [403, 'refused'], [429, 'refused'], [503, 'refused']] as const)('is that %i means %s', async (status, state) => {
    await look(OLD, 0, status, false);
    expect(await library.visit(KEY)).toMatchObject({ state, status, leadsTo: null });
  });

  it('is nothing while the page is still looking', async () => {
    await look(OLD, 0, null, false);
    expect(await library.visit(KEY)).toBeUndefined();
  });

  it('is that none are left, until one is found again', async () => {
    await look(OLD, 0);
    expect(await library.visit(KEY)).toMatchObject({ state: 'none-found' });
    await look(OLD, 1, null, false);
    expect(await library.visit(KEY)).toBeUndefined();
  });

  it('is cleared by a good visit to a page without highlights', async () => {
    await save('https://plain.example.com/', 0);
    await look('https://plain.example.com/', 0, 500);
    expect(await library.visit('plain.example.com')).toMatchObject({ state: 'refused' });
    await look('https://plain.example.com/', 0);
    expect(await library.visit('plain.example.com')).toBeUndefined();
  });

  it('is not stored for archived copies or unsaved pages, and never counts more than there are', async () => {
    await look(COPY, 0, 404);
    await look('https://unsaved.example.com/', 0, 404);
    expect(await library.visit(KEY)).toBeUndefined();
    await redirect();
    await look(NEW, 99);
    expect(await library.visit(KEY)).toMatchObject({ found: 2 });
  });
});

describe('the store', () => {
  it('does not count any of this as a change to the library', async () => {
    const { change } = await library.loadList();
    const before = await library.snapshot();
    await redirect();
    await look(NEW, 1);
    await library.forgetArrivals();
    expect((await library.loadList()).change).toBe(change);
    expect(await library.snapshot()).toEqual(before);
    expect(await library.arrival(TAB)).toBeNull();
  });

  it('drops the record with the page, with its address, and with a restore', async () => {
    await look(OLD, 0, 404);
    await library.editPage(KEY, { title: 'Same address' });
    expect(await library.visit(KEY)).toBeDefined();
    const moved = await library.editPage(KEY, { url: NEW });
    expect(await library.visit(KEY)).toBeUndefined();

    await look(NEW, 0, 404);
    await library.deletePage(moved);
    expect(await library.visit(moved)).toBeUndefined();

    await save('https://third.example.com/', 1);
    await look('https://third.example.com/', 0, 404);
    expect(await library.visit('third.example.com')).toBeDefined();
    await library.replaceAll(await library.snapshot(), (await library.loadList()).change);
    expect(await library.visit('third.example.com')).toBeUndefined();
  });

  it('keeps no record for a page that is deleted meanwhile', async () => {
    await library.deletePage(KEY);
    await library.updateVisit(KEY, () => ({ state: 'gone', status: 404, leadsTo: null, address: null, found: 0, dismissed: false }));
    expect(await library.visit(KEY)).toBeUndefined();
  });
});
