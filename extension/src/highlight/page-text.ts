/** The visible text of the page, and the way between places in it and ranges of the document. */
import type { Place } from './find';
import { rawPlace, squeeze, type Squeezed } from './squeeze';

/** Their text is not on the page as such. What is not displayed, like scripts, is found to be hidden anyway. */
const NOT_TEXT = new Set(['TEXTAREA', 'SELECT', 'OPTION', 'OPTGROUP', 'CANVAS', 'IFRAME', 'OBJECT', 'VIDEO', 'AUDIO', 'SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE']);

export interface PageText extends Squeezed {
  nodes: Text[];
  /** Where in `raw` each node starts. */
  starts: number[];
}

export function readPage(root: Node = document.documentElement): PageText {
  const nodes: Text[] = [];
  const starts: number[] = [];
  const parts: string[] = [];
  let length = 0;
  let parent: Element | null = null;
  let shown = false;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
    if (!/\S/.test(node.data)) continue;
    if (node.parentElement !== parent) {
      parent = node.parentElement;
      shown = parent !== null && !NOT_TEXT.has(parent.nodeName) && parent.checkVisibility({ visibilityProperty: true, checkVisibilityCSS: true });
    }
    if (!shown) continue;
    nodes.push(node);
    starts.push(length);
    // A line end between nodes keeps words apart that only the layout separates, as in table cells.
    parts.push(node.data, '\n');
    length += node.data.length + 1;
  }
  return { ...squeeze(parts.join('')), nodes, starts };
}

/** The index of the last of these increasing numbers that is not above `value`, or -1. */
function lastUpTo(sorted: ArrayLike<number>, value: number): number {
  let [low, high] = [0, sorted.length];
  while (low < high) {
    const middle = (low + high) >> 1;
    if ((sorted[middle] ?? Infinity) <= value) low = middle + 1;
    else high = middle;
  }
  return low - 1;
}

/** The range for a place, or null if the page has changed since it was read. */
export function rangeAt(page: PageText, place: Place): Range | null {
  const { start, end } = rawPlace(page, place.start, place.end);
  const [first, last] = [lastUpTo(page.starts, start), lastUpTo(page.starts, end - 1)];
  const [from, to] = [page.nodes[first], page.nodes[last]];
  const [fromStart, toStart] = [page.starts[first], page.starts[last]];
  if (!from?.isConnected || !to?.isConnected || fromStart === undefined || toStart === undefined) return null;
  if (start - fromStart > from.length || end - toStart > to.length) return null;
  const range = document.createRange();
  range.setStart(from, start - fromStart);
  range.setEnd(to, end - toStart);
  return range;
}

/** Where a range of the document is in the page's text, or null if it holds none of it. */
export function placeOf(page: PageText, range: Range): Place | null {
  let from: number | undefined;
  let to = 0;
  for (const [i, node] of page.nodes.entries()) {
    if (!range.intersectsNode(node)) {
      if (from !== undefined) break;
      continue;
    }
    const base = page.starts[i] ?? 0;
    from ??= base + (node === range.startContainer ? range.startOffset : 0);
    to = base + (node === range.endContainer ? range.endOffset : node.length);
  }
  if (from === undefined) return null;
  const [start, end] = [lastUpTo(page.at, from - 1) + 1, lastUpTo(page.at, to - 1) + 1];
  return start < end ? { start, end } : null;
}
