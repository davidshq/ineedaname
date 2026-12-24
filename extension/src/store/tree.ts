/** Nesting of collections. Each one names its parent; everything else is worked out from that. */
import type { CollectionRecord } from './types';

type Node = Pick<CollectionRecord, 'id' | 'parent'>;

/**
 * Parents that can be relied on. A missing parent, or one that leads back to
 * the collection itself, counts as none: two valid moves made on different
 * computers can form a loop once they are combined, and nothing may vanish.
 */
function parents(collections: readonly Node[]): Map<string, string | null> {
  const stated = new Map(collections.map((c) => [c.id, c.parent]));
  return new Map(collections.map((c) => {
    const parent = c.parent !== null && stated.has(c.parent) ? c.parent : null;
    return [c.id, parent !== null && isInside(stated, parent, c.id) ? null : parent];
  }));
}

/** True if `id` is `outer`, or is somewhere inside it. */
export function isInside(parentOf: ReadonlyMap<string, string | null>, id: string, outer: string): boolean {
  const seen = new Set<string>();
  for (let at: string | null | undefined = id; at != null && !seen.has(at); at = parentOf.get(at)) {
    if (at === outer) return true;
    seen.add(at);
  }
  return false;
}

/** The collections directly inside each one, in the order given. Those at the top level are under null. */
export function childrenOf<T extends Node>(collections: readonly T[]): Map<string | null, T[]> {
  const parentOf = parents(collections);
  const children = new Map<string | null, T[]>();
  for (const c of collections) {
    const parent = parentOf.get(c.id) ?? null;
    const list = children.get(parent);
    if (list) list.push(c);
    else children.set(parent, [c]);
  }
  return children;
}

/** For each collection, itself and every collection it is inside. */
export function withOuter(collections: readonly Node[]): Map<string, string[]> {
  const parentOf = parents(collections);
  return new Map(collections.map((c) => {
    const chain: string[] = [];
    for (let at: string | null = c.id; at !== null; at = parentOf.get(at) ?? null) chain.push(at);
    return [c.id, chain];
  }));
}
