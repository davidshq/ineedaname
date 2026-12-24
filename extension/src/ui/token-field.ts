import { cleanName } from '../store/names';
import { el, newId } from './dom';

export interface Token {
  label: string;
  /** Uses, shown beside a suggestion. */
  count?: number;
}

export interface TokenField {
  node: HTMLElement;
  /** Chosen labels, including any text typed but not yet entered. */
  values(): string[];
  set(labels: string[]): void;
}

const SHOWN = 8;

/** A text field that collects several names, with suggestions that can be picked by keyboard. */
export function tokenField(o: {
  label: string;
  values: string[];
  /** Best suggestions first. Read again on every keystroke. */
  options: () => readonly Token[];
  /** Whether names that aren't among the options can be entered. */
  allowNew: boolean;
  onChange?: () => void;
}): TokenField {
  const id = newId('tokens');
  let chosen = [...o.values];
  let shown: Token[] = [];
  let active = -1;

  const chips = el('span', { class: 'chips' });
  const input = el('input', {
    id, type: 'text', role: 'combobox', autocomplete: 'off', 'aria-autocomplete': 'list', 'aria-expanded': 'false', 'aria-controls': `${id}-list`,
  });
  const list = el('ul', { id: `${id}-list`, role: 'listbox', 'aria-label': `${o.label} suggestions`, hidden: true });
  const node = el('div', { class: 'field tokens' }, el('label', { for: id }, o.label), el('div', { class: 'token-box' }, chips, input), list);

  const isChosen = (label: string) => chosen.some((c) => c.toLowerCase() === label.toLowerCase());

  function drawChips() {
    chips.replaceChildren(
      ...chosen.map((label) => {
        const remove = el('button', { type: 'button', 'aria-label': `Remove ${label}` }, '\u00d7');
        remove.addEventListener('click', () => {
          chosen = chosen.filter((c) => c !== label);
          drawChips();
          input.focus();
          o.onChange?.();
        });
        return el('span', { class: 'chip' }, label, remove);
      }),
    );
  }

  function close() {
    shown = [];
    active = -1;
    drawList();
  }

  function drawList() {
    list.hidden = shown.length === 0;
    input.setAttribute('aria-expanded', String(shown.length > 0));
    if (active >= 0) input.setAttribute('aria-activedescendant', `${id}-${active}`);
    else input.removeAttribute('aria-activedescendant');
    list.replaceChildren(
      ...shown.map((t, i) => {
        const row = el('li', { id: `${id}-${i}`, role: 'option', 'aria-selected': String(i === active) }, el('span', {}, t.label),
          t.count === undefined ? null : el('span', { class: 'count' }, t.count.toLocaleString()));
        // mousedown, because the field would lose the focus before a click arrives.
        row.addEventListener('mousedown', (e) => { e.preventDefault(); add(t.label); });
        return row;
      }),
    );
  }

  function suggest() {
    const typed = cleanName(input.value).toLowerCase();
    shown = [];
    active = -1;
    if (typed) {
      const starts: Token[] = [];
      const contains: Token[] = [];
      for (const t of o.options()) {
        const at = t.label.toLowerCase().indexOf(typed);
        if (at < 0 || isChosen(t.label)) continue;
        (at === 0 ? starts : contains).push(t);
        if (starts.length === SHOWN) break;
      }
      shown = [...starts, ...contains].slice(0, SHOWN);
    }
    drawList();
  }

  /** The label to use for typed text: an existing spelling if there is one. */
  function resolve(raw: string): string | null {
    const name = cleanName(raw);
    if (!name) return null;
    const known = o.options().find((t) => t.label.toLowerCase() === name.toLowerCase());
    return known?.label ?? (o.allowNew ? name : null);
  }

  function add(raw: string) {
    const label = resolve(raw);
    if (label !== null && !isChosen(label)) {
      chosen.push(label);
      drawChips();
      o.onChange?.();
    }
    if (label !== null) input.value = '';
    close();
  }

  input.addEventListener('input', () => {
    if (input.value.includes(',')) input.value.split(',').forEach(add);
    else suggest();
  });
  input.addEventListener('blur', () => { if (input.value) add(input.value); close(); });
  input.addEventListener('keydown', (e) => {
    if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && shown.length) {
      active = (active + (e.key === 'ArrowDown' ? 1 : active < 0 ? 0 : -1) + shown.length) % shown.length;
      drawList();
    } else if (e.key === 'Enter' && (active >= 0 || input.value.trim())) {
      add(shown[active]?.label ?? input.value);
    } else if (e.key === 'Escape' && shown.length) {
      close();
    } else if (e.key === 'Backspace' && input.value === '' && chosen.length) {
      chosen.pop();
      drawChips();
      o.onChange?.();
      return;
    } else {
      return;
    }
    e.preventDefault();
  });

  drawChips();
  return {
    node,
    values: () => {
      const pending = resolve(input.value);
      return pending !== null && !isChosen(pending) ? [...chosen, pending] : [...chosen];
    },
    set: (labels) => { chosen = [...labels]; drawChips(); },
  };
}
