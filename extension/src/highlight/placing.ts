/**
 * Keeps track of where a page's highlights are. It looks at once, after changes to the page, and a last time after
 * 15 seconds, as many sites load their text late. Only then is a highlight missing.
 */
import { find, selectorFor, wanted, type Found } from './find';
import type { PageHighlight } from './messages';
import { rangeAt, readPage, type PageText } from './page-text';
import type { StoredSelector } from './selector';

const LOOK_FOR = 15_000;
/** Similar text is looked for once the page has been quiet for this long. */
const QUIET = 1000;
/** The least time between two looks. */
const PAUSE = 250;
/** How long to work before the page gets its turn. */
const AT_ONCE = 40;

export type State = 'same' | 'similar' | 'tie' | 'missing' | 'looking';

export interface Placed {
  highlight: PageHighlight;
  state: State;
  /** Where it is drawn, or null if it is not. */
  range: Range | null;
  /** Its place in the text of the page, for sorting. */
  start: number;
}

const nextTurn = () => new Promise<void>((done) => setTimeout(done));

export class Placing {
  private highlights: PageHighlight[] = [];
  private placed = new Map<string, Placed>();
  private readonly observer = new MutationObserver(() => this.onMutation());
  private timers: Partial<Record<'look' | 'quiet' | 'end', ReturnType<typeof setTimeout>>> = {};
  /** Goes up whenever the highlights change. A look that began under another number is of no use. */
  private round = 0;
  private over = true;
  private working: Promise<void> | null = null;
  private asked: { similar: boolean } | null = null;

  constructor(
    private readonly onPlaced: (placed: Placed[]) => void,
    /** Called when a highlight without a stored place is found with certainty. */
    private readonly onCertain: (id: string, selector: StoredSelector) => void,
  ) {}

  /** Looks for these highlights from now on. */
  start(highlights: PageHighlight[]): void {
    this.stop();
    this.highlights = highlights;
    const known = this.placed;
    this.placed = new Map(highlights.map((highlight) => [highlight.id, { state: 'looking', range: null, start: Infinity, ...known.get(highlight.id), highlight }]));
    if (!highlights.length) return this.show();
    this.over = false;
    this.observer.observe(document.documentElement, { subtree: true, childList: true, characterData: true });
    this.timers.end = setTimeout(() => {
      this.observer.disconnect();
      this.over = true;
      void this.look(true);
    }, LOOK_FOR);
    this.timers.quiet = setTimeout(() => void this.look(true), QUIET);
    void this.look(false);
  }

  /** Forgets the highlights and what was found. */
  clear(): void {
    this.stop();
    this.highlights = [];
    this.placed.clear();
    this.show();
  }

  /** Looks once more, now. Looks that are asked for during another one are combined into one after it. */
  look(similar: boolean): Promise<void> {
    this.asked = { similar: similar || (this.asked?.similar ?? false) };
    this.working ??= this.work().finally(() => { this.working = null; });
    return this.working;
  }

  private stop(): void {
    this.round++;
    this.over = true;
    this.asked = null;
    this.observer.disconnect();
    for (const timer of Object.values(this.timers)) clearTimeout(timer);
    this.timers = {};
  }

  private onMutation(): void {
    this.timers.look ??= setTimeout(() => {
      delete this.timers.look;
      void this.look(false);
    }, PAUSE);
    clearTimeout(this.timers.quiet);
    this.timers.quiet = setTimeout(() => void this.look(true), QUIET);
  }

  private async work(): Promise<void> {
    while (this.asked) {
      const { similar } = this.asked;
      this.asked = null;
      await this.lookOnce(similar);
    }
  }

  private async lookOnce(similar: boolean): Promise<void> {
    const { round, highlights } = this;
    if (!highlights.length) return;
    let since = performance.now();
    const page = readPage();
    const next = new Map<string, Placed>();
    const certain: [string, StoredSelector][] = [];
    for (const highlight of highlights) {
      if (performance.now() - since > AT_ONCE) {
        await nextTurn();
        // The highlights may have changed meanwhile. A change of the page leads to another look.
        if (round !== this.round) return;
        since = performance.now();
      }
      const found = find(page, wanted(highlight.quote, highlight.selector), similar);
      next.set(highlight.id, this.place(page, highlight, found, similar));
      if (similar && highlight.unplaced && found.state === 'same') certain.push([highlight.id, selectorFor(page, found, highlight.quote)]);
    }
    this.placed = next;
    this.show();
    for (const [id, selector] of certain) {
      const highlight = highlights.find((h) => h.id === id);
      if (highlight) Object.assign(highlight, { selector, unplaced: false });
      this.onCertain(id, selector);
    }
  }

  private place(page: PageText, highlight: PageHighlight, found: Found, similar: boolean): Placed {
    if ('start' in found) {
      const range = rangeAt(page, found);
      if (range) return { highlight, state: found.state, range, start: found.start };
    }
    // This look was not for similar text, so what an earlier one found still stands while it is on the page.
    const before = this.placed.get(highlight.id);
    if (!similar && before?.state === 'similar' && before.range && !before.range.collapsed && before.range.startContainer.isConnected) return before;
    const state = found.state === 'tie' ? 'tie' : this.over || before?.state === 'missing' ? 'missing' : 'looking';
    return { highlight, state, range: null, start: Infinity };
  }

  private show(): void {
    this.onPlaced([...this.placed.values()]);
  }
}
