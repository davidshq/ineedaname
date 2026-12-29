import { describe, expect, it } from 'vitest';
import { isWordEdge, rawPlace, squeeze } from './squeeze';

describe('squeezed text', () => {
  it.each([
    ['spaces of every kind', ' a\u00a0b\n\t c\u2003d ', 'abcd'],
    ['invisible characters', 'so\u00adft\u200bzero\ufeff\u200emark', 'softzeromark'],
    ['quotes', '\u201cIt\u2019s\u201d \u00abso\u00bb', '"It\'s""so"'],
    ['dashes', 'a\u2014b\u2013c\u2212d\u2011e', 'a-b-c-d-e'],
    ['an ellipsis and ligatures, which get longer', 'e\ufb03cient\u2026', 'efficient...'],
    ['characters of two code units', 'a\ud83d\udc4d b', 'a\ud83d\udc4db'],
  ])('has one form for %s', (_what, raw, text) => expect(squeeze(raw).text).toBe(text));

  it('is the same for an accent stored either way', () => expect(squeeze('caf\u00e9').text).toBe(squeeze('cafe\u0301').text));

  it('leads back to where each part came from', () => {
    const raw = ' The \u201co\ufb03ce\u201d\u2026 \ud83d\udc4d caf\u00e9!';
    const page = squeeze(raw);
    const back = (part: string) => {
      const start = page.text.indexOf(squeeze(part).text);
      const place = rawPlace(page, start, start + squeeze(part).text.length);
      return raw.slice(place.start, place.end);
    };
    for (const part of ['The', '\u201co\ufb03ce\u201d', '\u2026', '\ud83d\udc4d', 'caf\u00e9', '\ud83d\udc4d caf\u00e9!', raw.trim()]) expect(back(part)).toBe(part);
  });

  it('knows where words start and end', () => {
    const page = squeeze('to start, art');
    const edges = [...page.text].map((_, i) => i).filter((i) => isWordEdge(page, i));
    expect(edges.map((i) => page.text.slice(i, i + 2))).toEqual(['to', 'st', ',a', 'ar']);
  });
});
