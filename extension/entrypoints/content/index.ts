import { selectorFor } from '../../src/highlight/find';
import type { Answer, PageAnswers, PageMessage, SavedPage, TabMessage } from '../../src/highlight/messages';
import { placeOf, readPage } from '../../src/highlight/page-text';
import { Placing, type Placed } from '../../src/highlight/placing';
import { squeeze } from '../../src/highlight/squeeze';
import { PageUi } from '../../src/highlight/ui';
import { normalizeUrl } from '../../src/url/normalize';
import { noticeFor } from '../../src/visits/say';
import type { Look } from '../../src/visits/visits';
import './style.css';

const NAME = 'ineedaname';
/** Clicks on these belong to the page, even where their text is highlighted. */
const CONTROLS = 'a[href], button, input, select, textarea, label, summary, [role="button"], [role="link"], [contenteditable]';

export default defineContentScript({
  matches: ['http://*/*', 'https://*/*'],
  runAt: 'document_idle',
  main(ctx) {
    // Not in Chrome's viewers for PDFs and pictures.
    if (!/html|^text\/plain$/.test(document.contentType)) return;

    let ui: PageUi | null = null;
    let blocked = true;
    let placed: Placed[] = [];
    /** The page the highlights are for. */
    let shownFor: string | null = null;
    /** Goes up with every question about the highlights, so that only the last answer counts. */
    let asking = 0;
    let saved: SavedPage | null = null;
    /** The status that the site answered with, and for which page. A script can have changed the address since, and may put it back. */
    const [entry] = performance.getEntriesByType('navigation');
    const loaded = entry instanceof PerformanceNavigationTiming ? { key: normalizeUrl(entry.name), status: entry.responseStatus || null } : null;
    /** What the worker was last told, and whether it has stored it. */
    let told = '';
    let telling: Promise<unknown> = Promise.resolve();

    const placing = new Placing(
      (next) => {
        placed = next;
        const ranges = next.flatMap((p) => p.range ?? []);
        if (ranges.length) CSS.highlights.set(NAME, new Highlight(...ranges));
        else CSS.highlights.delete(NAME);
        if (next.length || ui) onPage().show(next, notice());
        if (next.length) tell();
      },
      (id, selector) => {
        ask({ type: 'place-highlight', address: location.href, id, selector })
          .catch((error: unknown) => console.debug('Could not store the place of a highlight. It is tried again on the next visit.', error));
      },
    );

    function onPage(): PageUi {
      ui ??= new PageUi({ highlight: () => void highlight(), remove, opened: () => void placing.look(true), useAddress: () => decide('use-address', 'Address updated.'), notSame: () => decide('not-same-page', 'Its highlights are no longer shown here.') });
      ui.attach();
      return ui;
    }

    /**
     * What was found so far. Text that is there more than once is on the page too, but says little about whether another
     * address has the same page.
     */
    function look(): Look {
      return {
        status: loaded && shownFor === loaded.key ? loaded.status : null,
        found: placed.filter((p) => p.state === 'same' || p.state === 'similar' || (p.state === 'tie' && saved?.as !== 'moved')).length,
        finished: placed.every((p) => p.state !== 'looking'),
      };
    }

    const notice = () => {
      const text = saved && placed.length ? noticeFor({ ...saved, ...look(), total: placed.length }) : null;
      return text && { ...text, link: text.archive ? saved?.archive ?? null : null };
    };

    /** Tells the worker what was found, when there is something new to tell. */
    function tell(): void {
      if (!saved) return;
      const now = look();
      if (!now.found && !now.finished && now.status === null) return;
      const news = JSON.stringify(now);
      if (news === told) return;
      told = news;
      telling = ask({ type: 'looked', address: location.href, ...now })
        .catch((error: unknown) => console.debug('Could not store what this visit found', error));
    }

    async function ask<T extends PageMessage>(message: T): Promise<PageAnswers[T['type']]> {
      if (ctx.isInvalid) throw new Error('The extension was updated. Reload this page to go on highlighting.');
      const answer: Answer<PageAnswers[T['type']]> | undefined = await browser.runtime.sendMessage(message);
      if (!answer) throw new Error('The extension did not answer. Reload the page and try again.');
      if ('error' in answer) throw new Error(answer.error);
      return answer.done;
    }

    const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

    /** Gets the page's highlights and looks for them. Nothing of the page is read before the site is known to be allowed. */
    async function refresh(): Promise<void> {
      const mine = ++asking;
      const key = normalizeUrl(location.href);
      if (key !== shownFor) {
        placing.clear();
        ui?.hideBar();
        saved = null;
      }
      shownFor = key;
      try {
        const answer = await ask({ type: 'page-highlights', address: location.href });
        if (mine !== asking) return;
        blocked = answer.blocked;
        saved = answer.saved;
        told = '';
        if (blocked) {
          placing.clear();
          ui?.remove();
          ui = null;
        } else {
          placing.start(answer.highlights);
          if (!answer.highlights.length) tell();
        }
      } catch (error) {
        // The address may have changed again, and then there is another call. Otherwise the next visit asks again.
        console.debug('Could not get the highlights of this page', error);
      }
    }

    /** The selected text, or null if there is none that can be highlighted. */
    function selected(): { range: Range; text: string } | null {
      const selection = getSelection();
      if (!selection?.rangeCount || selection.isCollapsed) return null;
      if (document.activeElement?.matches('input, textarea') || document.designMode === 'on') return null;
      const range = selection.getRangeAt(0);
      const around = range.commonAncestorContainer;
      const element = around instanceof HTMLElement ? around : around.parentElement;
      const text = selection.toString();
      if ((element instanceof HTMLElement && element.isContentEditable) || !text.trim()) return null;
      return { range: range.cloneRange(), text };
    }

    async function highlight(): Promise<void> {
      const chosen = selected();
      const address = location.href;
      if (!chosen) {
        onPage().say('Select some text on the page first.');
        return;
      }
      try {
        const page = readPage();
        const place = placeOf(page, chosen.range);
        if (!place) throw new Error('That text can\'t be highlighted.');
        // What is stored must be what the page is searched for later.
        const same = squeeze(chosen.text).text === page.text.slice(place.start, place.end);
        const quote = same ? chosen.text.trim() : selectorQuote(page, place);
        const known = placed.some((p) => p.range && p.start === place.start && squeeze(p.highlight.quote).text === page.text.slice(place.start, place.end));
        if (known) {
          onPage().say('That text is already highlighted.');
        } else {
          // Whether this belongs to a page saved under another address depends on what was found here.
          await telling;
          const { savedPage } = await ask({ type: 'add-highlight', address, quote, selector: selectorFor(page, place, quote) });
          onPage().say(savedPage ? 'Highlighted. The page is saved to your inbox.' : 'Highlighted.');
        }
        ui?.hideBar();
        getSelection()?.removeAllRanges();
      } catch (error) {
        onPage().complain(messageOf(error));
      }
    }

    /** The text of a place as the page has it, with single spaces. */
    function selectorQuote(page: ReturnType<typeof readPage>, place: { start: number; end: number }): string {
      const [start, end] = [page.at[place.start] ?? 0, page.at[place.end] ?? page.raw.length];
      return page.raw.slice(start, end).replace(/\s+/g, ' ').trim();
    }

    async function remove(id: string): Promise<void> {
      try {
        await ask({ type: 'remove-highlight', address: location.href, id });
        ui?.hideBar();
        onPage().say('Highlight removed.');
      } catch (error) {
        onPage().complain(messageOf(error));
      }
    }

    async function decide(type: 'use-address' | 'not-same-page', done: string): Promise<void> {
      try {
        await telling;
        await ask({ type, address: location.href });
        onPage().say(done);
      } catch (error) {
        onPage().complain(messageOf(error));
      }
    }

    function offer(): void {
      const chosen = blocked ? null : selected();
      if (chosen) onPage().offerHighlight(chosen.range);
    }

    ctx.addEventListener(document, 'pointerup', (e) => {
      // The browser changes the selection after this event.
      if (e.isTrusted && !ui?.owns(e)) ctx.setTimeout(offer, 0);
    });
    ctx.addEventListener(document, 'keyup', (e) => {
      if (e.isTrusted && (e.shiftKey || e.key === 'Shift')) offer();
    });
    ctx.addEventListener(document, 'selectionchange', () => {
      if (getSelection()?.isCollapsed ?? true) ui?.selectionEnded();
    });
    ctx.addEventListener(document, 'pointerdown', (e) => {
      if (!ui?.owns(e)) ui?.hideBar();
    });
    ctx.addEventListener(document, 'click', (e) => {
      if (!e.isTrusted || blocked || ui?.owns(e) || !getSelection()?.isCollapsed) return;
      if (e.target instanceof Element && e.target.closest(CONTROLS)) return;
      const at = ({ range }: Placed) => [...(range?.getClientRects() ?? [])].some((r) => e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom);
      const hit = placed.find(at);
      if (hit) onPage().offerRemoval(hit);
    });
    ctx.addEventListener(window, 'scroll', () => ui?.moveBar(), { capture: true, passive: true });
    // A page that comes back from the back/forward cache has missed what changed meanwhile.
    ctx.addEventListener(window, 'pageshow', (e) => { if (e.persisted) void refresh(); });

    browser.runtime.onMessage.addListener((message: TabMessage) => {
      if (message.type === 'look-again') void refresh();
      else if (blocked) return;
      else if (message.type === 'highlight-selection') void highlight();
      else if (message.type === 'open-panel') onPage().openPanel();
    });
    void refresh();
  },
});
