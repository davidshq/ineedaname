/** What the extension adds to a page: the bar at a selection or a highlight, messages, and the panel at the side. */
import { button, confirmButton, count, day, el } from '../ui/dom';
import type { Notice } from '../visits/say';
import type { Placed, State } from './placing';
import css from './ui.css?inline';

const SAY: Record<State, string> = {
  same: '',
  similar: 'The text has changed since',
  tie: 'This text is on the page more than once',
  missing: 'No longer on this page',
  looking: 'Looking for it on this page...',
};
const MESSAGE_FOR = 5000;

export interface PageActions {
  highlight: () => void;
  remove: (id: string) => Promise<void>;
  /** The panel was opened, so look again for what was not found. */
  opened: () => void;
  /** The saved page has moved to this address. */
  useAddress: () => Promise<void>;
  notSame: () => Promise<void>;
}

interface Item {
  node: HTMLLIElement;
  state: HTMLElement;
  quote: HTMLElement;
  drawn: boolean;
}

export class PageUi {
  private readonly host = document.createElement('ineedaname-highlights');
  private readonly bar = el('div', { class: 'bar', role: 'group', 'aria-label': 'Highlighting', hidden: true });
  private readonly said = el('div', { role: 'status' });
  private readonly problem = el('div', { role: 'alert', class: 'problem' });
  private readonly tab = el('button', { type: 'button', class: 'tab', 'aria-expanded': 'false', hidden: true });
  private readonly heading = el('h2', {});
  private readonly list = el('ul', {});
  private readonly notice = el('div', { class: 'notice', hidden: true });
  private noticed = '';
  private readonly close = button('Close', () => this.closePanel(), 'quiet');
  private readonly panel = el('section', { class: 'panel', 'aria-label': 'Highlights on this page', hidden: true },
    el('div', { class: 'top' }, this.heading, this.close), this.notice, this.list);
  private readonly items = new Map<string, Item>();
  private placed: Placed[] = [];
  private barAt: Range | null = null;
  /** The bar offers to highlight the selection, so it goes when that ends. */
  private forSelection = false;
  private messageTimer: ReturnType<typeof setTimeout> | undefined;
  /** What had the focus before the panel was opened. */
  private cameFrom: Element | null = null;

  constructor(private readonly actions: PageActions) {
    // Closed, so that the page's scripts can neither read the notes nor press the buttons. Tests have to get in.
    const root = this.host.attachShadow({ mode: import.meta.env.MODE === 'e2e' ? 'open' : 'closed' });
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(css);
    root.adoptedStyleSheets = [sheet];
    const ui = el('div', { class: 'ui' }, this.bar, el('div', { class: 'message' }, this.said, this.problem), this.tab, this.panel);
    root.append(ui);
    // Keys typed here are not for the page's own shortcuts.
    for (const type of ['keydown', 'keyup', 'keypress'] as const) ui.addEventListener(type, (e) => e.stopPropagation());
    ui.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      if (!this.bar.hidden) this.hideBar();
      else this.closePanel();
    });
    // Pressing a button must not end the selection that it is for.
    this.bar.addEventListener('pointerdown', (e) => e.preventDefault());
    this.bar.addEventListener('mousedown', (e) => e.preventDefault());
    this.tab.addEventListener('click', () => this.openPanel());
  }

  /** Puts it on the page, also when the page has taken it off. */
  attach(): void {
    if (!this.host.isConnected) document.documentElement.append(this.host);
  }

  owns(event: Event): boolean {
    return event.composedPath().includes(this.host);
  }

  remove(): void {
    clearTimeout(this.messageTimer);
    this.host.remove();
  }

  // ---- messages

  say(text: string): void {
    this.message(text, '');
  }

  complain(text: string): void {
    this.message('', text);
  }

  private message(text: string, problem: string): void {
    clearTimeout(this.messageTimer);
    this.said.textContent = text;
    this.problem.textContent = problem;
    // An error stays until something else is said, as it asks for more reading.
    if (text) this.messageTimer = setTimeout(() => { this.said.textContent = ''; }, MESSAGE_FOR);
  }

  // ---- the bar

  offerHighlight(range: Range): void {
    this.showBar(range, button('Highlight', () => this.actions.highlight(), 'primary'));
    this.forSelection = true;
  }

  selectionEnded(): void {
    if (this.forSelection) this.hideBar();
  }

  offerRemoval({ highlight, range }: Placed): void {
    if (range) this.showBar(range, this.removal(highlight.id));
  }

  hideBar(): void {
    this.bar.hidden = true;
    this.barAt = null;
    this.forSelection = false;
    this.bar.replaceChildren();
  }

  /** Keeps the bar at its text while the page scrolls. */
  moveBar(): void {
    const at = [...(this.barAt?.getClientRects() ?? [])].at(-1);
    if (!at) return;
    const { offsetWidth: width, offsetHeight: height } = this.bar;
    const below = at.bottom + 8;
    const top = below + height > innerHeight ? at.top - height - 8 : below;
    this.bar.style.left = `${Math.max(8, Math.min(at.right - width / 2, innerWidth - width - 8))}px`;
    this.bar.style.top = `${top}px`;
  }

  private showBar(range: Range, content: HTMLElement): void {
    this.barAt = range;
    this.forSelection = false;
    this.bar.replaceChildren(content);
    this.bar.hidden = false;
    this.moveBar();
  }

  private removal(id: string): HTMLElement {
    return confirmButton('Remove highlight', 'Remove this highlight?', 'Remove', () => void this.actions.remove(id));
  }

  // ---- the panel

  show(placed: Placed[], notice: (Notice & { link: string | null }) | null): void {
    this.placed = placed;
    this.showNotice(notice);
    const missing = placed.filter((p) => p.state === 'missing').length;
    const total = count(placed.length, 'highlight');
    this.heading.textContent = total;
    this.tab.replaceChildren(total, missing ? el('span', { class: 'problem' }, `${missing.toLocaleString()} missing`) : '', notice ? el('span', {}, notice.short) : '');
    const none = placed.length === 0;
    if (none && !this.panel.hidden) this.closePanel();
    this.tab.hidden = none || !this.panel.hidden;
    if (!this.panel.hidden) this.fill();
  }

  /** The sentence about the whole page. It is said once, as the panel may be closed. */
  private showNotice(notice: (Notice & { link: string | null }) | null): void {
    const now = JSON.stringify(notice);
    if (now === this.noticed) return;
    const { short: before } = (JSON.parse(this.noticed || 'null') ?? {}) as Partial<Notice>;
    this.noticed = now;
    const hadFocus = this.notice.matches(':focus-within');
    this.notice.hidden = notice === null;
    if (!notice) {
      this.notice.replaceChildren();
    } else {
      this.notice.replaceChildren(
        el('p', {}, notice.text),
        notice.offer ? el('div', { class: 'confirm' },
          button('Use this address', () => void this.actions.useAddress(), 'primary'),
          button('Not the same page', () => void this.actions.notSame())) : '',
        notice.link ? el('p', {}, el('a', { href: notice.link, target: '_blank', rel: 'noopener noreferrer' }, 'Look for a copy in the Internet Archive')) : '',
        notice.link ? el('p', { class: 'soft' }, "This sends the page's address to archive.org.") : '',
      );
      if (notice.short !== before) this.say(`${notice.short}.`);
    }
    if (hadFocus && !this.panel.hidden) (this.notice.querySelector('button') ?? this.close).focus();
  }

  openPanel(): void {
    if (!this.placed.length) {
      this.say('There are no highlights on this page.');
      return;
    }
    if (this.panel.hidden) {
      this.cameFrom = document.activeElement === this.host ? null : document.activeElement;
      this.items.clear();
      this.list.replaceChildren();
      this.panel.hidden = false;
      this.tab.hidden = true;
      this.fill();
      this.actions.opened();
    }
    this.close.focus();
  }

  private closePanel(): void {
    if (this.panel.hidden) return;
    this.panel.hidden = true;
    this.tab.hidden = this.placed.length === 0;
    const back = this.cameFrom;
    this.cameFrom = null;
    if (back instanceof HTMLElement && back.isConnected && back !== document.body) back.focus();
    else if (!this.tab.hidden) this.tab.focus();
  }

  /** Brings the list up to date. Entries that stay are kept, so that the focus and an open question are not lost. */
  private fill(): void {
    const focused = this.list.querySelector('li:focus-within');
    const place = [...this.list.children].findIndex((n) => n === focused);
    const wanted = new Set(this.placed.map((p) => p.highlight.id));
    for (const [id, item] of this.items) {
      if (wanted.has(id)) continue;
      item.node.remove();
      this.items.delete(id);
    }
    for (const p of this.placed) {
      const known = this.items.get(p.highlight.id);
      if (!known) this.items.set(p.highlight.id, this.item(p));
      else this.update(known, p);
    }
    const sorted = [...this.placed].sort((a, b) => Number(a.range !== null) - Number(b.range !== null) || (a.range && b.range ? a.start - b.start : 0));
    const nodes = sorted.flatMap((p) => this.items.get(p.highlight.id)?.node ?? []);
    const stays = focused?.isConnected ?? false;
    // Moving an entry would take the focus from it, so while one has it, only new ones are added.
    if (stays) for (const node of nodes) { if (!node.isConnected) this.list.append(node); }
    else if (nodes.some((node, i) => this.list.children[i] !== node)) this.list.replaceChildren(...nodes);
    // The entry with the focus was removed: go to the one that took its place.
    if (focused && !stays) (this.list.children[Math.min(place, this.list.children.length - 1)]?.querySelector('button') ?? this.close).focus();
  }

  private item(p: Placed): Item {
    const { id, note, createdAt } = p.highlight;
    const item: Item = { node: el('li', {}), state: el('div', { class: 'state' }), quote: el('div', {}), drawn: false };
    item.node.append(item.state, item.quote, note ? el('div', { class: 'note' }, note) : '', el('div', { class: 'soft' }, day(createdAt)), this.removal(id));
    this.update(item, p, true);
    return item;
  }

  private update(item: Item, { highlight: { id, quote }, state, range }: Placed, isNew = false): void {
    if (item.state.textContent !== SAY[state]) item.state.textContent = SAY[state];
    item.state.hidden = SAY[state] === '';
    const drawn = range !== null;
    if (!isNew && drawn === item.drawn) return;
    item.drawn = drawn;
    const next = drawn ? el('button', { type: 'button', class: 'quote', title: 'Go to it on the page' }, quote) : el('div', { class: 'quote' }, quote);
    if (drawn) next.addEventListener('click', () => this.jump(id));
    item.quote.replaceWith(next);
    item.quote = next;
  }

  private jump(id: string): void {
    const range = this.placed.find((p) => p.highlight.id === id)?.range;
    range?.startContainer.parentElement?.scrollIntoView({ block: 'center' });
    // The element can be far taller than the window.
    const at = range?.getBoundingClientRect();
    if (at && (at.top < 0 || at.top > innerHeight - 40)) scrollBy(0, at.top - innerHeight / 3);
  }
}
