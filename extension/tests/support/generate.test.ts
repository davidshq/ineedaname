import { expect, it } from 'vitest';
import { htmlToText, looksLikeHtml } from '../../src/import/text';
import { makeFullLibrary, makeLibrary } from './generate';

it('makes a full-size library of distinct pages and highlights', () => {
  const data = makeLibrary(60_000, 15_000);
  expect(new Set(data.pages.map((p) => p.key)).size).toBe(60_000);
  expect(new Set(data.annotations.map((a) => a.id)).size).toBe(15_000);
  expect(data.pages.every((p) => p.url.includes('.example/'))).toBe(true);
});

it('makes highlights of the size and shape of the real ones', async () => {
  const data = makeFullLibrary();
  expect(data.pages).toHaveLength(60_000);
  expect(new Set(data.annotations.map((a) => a.id)).size).toBe(data.annotations.length);
  const keys = new Set(data.pages.map((p) => p.key));
  expect(data.annotations.every((a) => keys.has(a.pageKey))).toBe(true);

  // The figures are from the table in design.md of import-diigo-highlights.
  const real = data.annotations.filter((a) => a.source === 'diigo');
  const marked = real.flatMap((a) => (a.original?.quote ? [{ raw: a.original.quote, text: a.quote }] : []));
  const total = (sizes: number[]) => sizes.reduce((a, b) => a + b, 0);
  const near = (value: number, expected: number, share = 0.05) => {
    expect(value).toBeGreaterThan(expected * (1 - share));
    expect(value).toBeLessThan(expected * (1 + share));
  };
  near(real.length, 244_794, 0.03);
  near(marked.length / real.length, 0.639, 0.01);
  near(total(real.map((a) => a.quote.length)), 65_000_000);
  near(total(real.map((a) => (a.original?.quote ?? a.quote).length)), 101_800_000);
  near(real.filter((a) => /[^\0-\xff]/.test(a.quote)).length / real.length, 0.29);
  near(real.filter((a) => a.createdAt === null).length, 2493, 0.1);
  near(real.filter((a) => a.note).length, 304);
  const perPage = new Map<string, number>();
  for (const a of real) perPage.set(a.pageKey, (perPage.get(a.pageKey) ?? 0) + 1);
  expect(perPage.size).toBe(36_764);
  near(Math.max(...perPage.values()), 545, 0.4);
  // Not all of them, to keep the test short.
  for (const { raw, text } of marked.slice(0, 5000)) {
    if (!looksLikeHtml(raw) || htmlToText(raw) !== text) expect.fail('The markup does not read as the highlight.');
  }
  // Text that compresses too well would make backups look smaller than they are.
  const sample = new Blob([real.slice(0, 40_000).map((a) => a.quote).join('\n')]);
  const zipped = await new Response(sample.stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer();
  near(zipped.byteLength / sample.size, 0.367, 0.1);
});
