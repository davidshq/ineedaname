import { el, newId } from './dom';

/**
 * A list of equal-height rows that puts only the visible ones in the page, so
 * it opens as fast with 60,000 rows as with 60. Arrow keys move the choice.
 */
export function virtualList<T>(o: {
  label: string;
  rowHeight: number;
  keyOf: (row: T) => string;
  render: (row: T) => HTMLElement;
  onChoose: (row: T) => void;
}) {
  const id = newId('list');
  let rows: T[] = [];
  let chosen: string | null = null;
  const filler = el('div', { class: 'filler', role: 'presentation' });
  const node = el('div', { id, class: 'list', role: 'listbox', tabindex: 0, 'aria-label': o.label }, filler);

  const chosenIndex = () => (chosen === null ? -1 : rows.findIndex((r) => o.keyOf(r) === chosen));

  function draw() {
    const first = Math.max(0, Math.floor(node.scrollTop / o.rowHeight) - 4);
    const last = Math.min(rows.length, Math.ceil((node.scrollTop + node.clientHeight) / o.rowHeight) + 4);
    filler.style.height = `${rows.length * o.rowHeight}px`;
    let active = '';
    filler.replaceChildren(
      ...rows.slice(first, last).map((row, n) => {
        const i = first + n;
        const isChosen = o.keyOf(row) === chosen;
        const option = el('div', {
          id: `${id}-${i}`, class: 'option', role: 'option', 'aria-selected': String(isChosen), 'aria-setsize': rows.length, 'aria-posinset': i + 1,
        }, o.render(row));
        if (isChosen) active = option.id;
        option.style.top = `${i * o.rowHeight}px`;
        option.style.height = `${o.rowHeight}px`;
        option.addEventListener('click', () => choose(row));
        return option;
      }),
    );
    if (active) node.setAttribute('aria-activedescendant', active);
    else node.removeAttribute('aria-activedescendant');
  }

  function choose(row: T) {
    chosen = o.keyOf(row);
    draw();
    o.onChoose(row);
  }

  function reveal(i: number) {
    const top = i * o.rowHeight;
    if (top < node.scrollTop) node.scrollTop = top;
    else if (top + o.rowHeight > node.scrollTop + node.clientHeight) node.scrollTop = top + o.rowHeight - node.clientHeight;
  }

  node.addEventListener('scroll', draw);
  new ResizeObserver(draw).observe(node);
  node.addEventListener('keydown', (e) => {
    const page = Math.max(1, Math.floor(node.clientHeight / o.rowHeight) - 1);
    const now = chosenIndex();
    const to = { ArrowDown: now + 1, ArrowUp: now - 1, PageDown: now + page, PageUp: now - page, Home: 0, End: rows.length - 1 }[e.key];
    if (to === undefined || !rows.length) return;
    e.preventDefault();
    const i = Math.max(0, Math.min(rows.length - 1, to));
    const row = rows[i];
    if (row === undefined) return;
    reveal(i);
    choose(row);
  });

  return {
    node,
    /** Shows new rows. Keeps the scroll position unless `toTop`. */
    show(next: T[], toTop: boolean) {
      rows = next;
      filler.style.height = `${rows.length * o.rowHeight}px`;
      if (toTop) node.scrollTop = 0;
      draw();
    },
    /** Marks a row as chosen without announcing it, or none. */
    mark(key: string | null, scroll = false) {
      chosen = key;
      const i = chosenIndex();
      if (scroll && i >= 0) reveal(i);
      draw();
    },
  };
}
