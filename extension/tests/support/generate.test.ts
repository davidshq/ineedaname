import { expect, it } from 'vitest';
import { makeLibrary } from './generate';

it('makes a full-size library of distinct pages and highlights', () => {
  const data = makeLibrary(60_000, 15_000);
  expect(new Set(data.pages.map((p) => p.key)).size).toBe(60_000);
  expect(new Set(data.annotations.map((a) => a.id)).size).toBe(15_000);
  expect(data.pages.every((p) => p.url.includes('.example/'))).toBe(true);
});
