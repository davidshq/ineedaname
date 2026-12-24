type Child = Node | string | null | undefined | false;
type Attributes = Record<string, string | number | boolean | null | undefined>;

/**
 * Creates an element. Attributes only, and text children are always text, so
 * nothing from a web page can become markup. true sets a bare attribute;
 * false, null and undefined leave it off.
 */
export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attributes: Attributes = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) {
    if (value === false || value === null || value === undefined) continue;
    node.setAttribute(name, value === true ? '' : String(value));
  }
  node.append(...children.filter((c) => c !== null && c !== undefined && c !== false));
  return node;
}

export function button(label: string, onClick: () => void, look: 'primary' | 'secondary' | 'quiet' | 'danger' = 'secondary') {
  const node = el('button', { type: 'button', class: look }, label);
  node.addEventListener('click', onClick);
  return node;
}

/** A button that asks once more, in place, before doing something that can't be undone. */
export function confirmButton(label: string, question: string, confirm: string, onConfirm: () => void): HTMLElement {
  const box = el('div', { class: 'confirm' });
  const reset = () => box.replaceChildren(ask);
  const ask = button(label, () => {
    const no = button('Cancel', () => { reset(); ask.focus(); }, 'quiet');
    box.replaceChildren(el('span', { role: 'alert' }, question), button(confirm, onConfirm, 'danger'), no);
    no.focus();
  }, 'danger');
  reset();
  return box;
}

let ids = 0;
export const newId = (name: string) => `${name}-${++ids}`;

export function required<T extends Element>(selector: string): T {
  const found = document.querySelector<T>(selector);
  if (!found) throw new Error(`Missing ${selector}`);
  return found;
}

export const count = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`;

export const day = (ms: number | null) =>
  ms === null ? 'Date unknown' : new Date(ms).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

export const dayAndTime = (ms: number) => new Date(ms).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
