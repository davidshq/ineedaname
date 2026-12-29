import { describe, expect, it } from 'vitest';
import { find, selectorFor, wanted, type Found } from './find';
import { isSelector, type StoredSelector } from './selector';
import { rawPlace, squeeze } from './squeeze';

const PASSAGE = 'The harbour was quiet that morning, and nobody saw the small boat leave.';
const REST = 'Later on the wind rose, and with it came the rain that people still talk about.';

/** What is found, as the text of the page. */
function look(page: string, quote: string, selector: StoredSelector | null = null, orSimilar = true): { state: Found['state']; text?: string; start?: number } {
  const squeezed = squeeze(page);
  const found = find(squeezed, wanted(quote, selector), orSimilar);
  if (!('start' in found)) return found;
  const place = rawPlace(squeezed, found.start, found.end);
  return { state: found.state, text: page.slice(place.start, place.end), start: place.start };
}

/** The selector made for the nth copy of a text. */
function selectorOf(page: string, quote: string, nth = 1): StoredSelector {
  const squeezed = squeeze(page);
  const text = squeeze(quote).text;
  let start = -1;
  for (let i = 0; i < nth; i++) start = squeezed.text.indexOf(text, start + 1);
  return selectorFor(squeezed, { start, end: start + text.length }, quote);
}

describe('the same text', () => {
  it('is found whatever the spacing and the style of quotes', () => {
    const page = `${REST}\n\n  She said:   \u201cIt\u2019s \u2014 quite\n good\u201d. ${REST}`;
    expect(look(page, '"It\'s-quite good"')).toMatchObject({ state: 'same', text: '\u201cIt\u2019s \u2014 quite\n good\u201d' });
  });

  it('is preferred to similar text', () => {
    expect(look(`${PASSAGE.replace('small', 'big')} ${PASSAGE}`, PASSAGE)).toMatchObject({ state: 'same', start: PASSAGE.length - 1 });
  });

  it('is found at any length', () => {
    const long = Array.from({ length: 2000 }, (_, i) => `word${i}`).join(' ');
    expect(look(`${REST} ${long} ${REST}`, long).state).toBe('same');
    expect(look(`${REST} ${long.replace('word5 ', 'other ')} ${REST}`, long).state).toBe('missing');
  });

  it('is whole words when it is short and nothing else is known', () => {
    expect(look('We start here with art.', 'art')).toMatchObject({ state: 'same', start: 19 });
    expect(look('We start here.', 'art').state).toBe('missing');
    expect(look('We start here.', 'art', selectorOf('We start here.', 'art'))).toMatchObject({ state: 'same', start: 5 });
  });

  it('is not taken from inside another word when it is short and its passage is gone', () => {
    const page = 'We like art very much here. Other things follow in the text after that.';
    const selector = selectorOf(page, 'art');
    expect(look('Nothing is left, but we start again.', 'art', selector).state).toBe('missing');
    expect(look('He sees a start and a chart and a part.', 'art', selector).state).toBe('missing');
    // One side is enough, as the text on the other may have been edited.
    expect(look(page.replace('We like', 'They hate'), 'art', selector)).toMatchObject({ state: 'same', start: 10 });
    expect(look(page.replace('very much', 'a little'), 'art', selector)).toMatchObject({ state: 'same', start: 8 });
  });

  it('is found at the edge of the page, where nothing is around it', () => {
    const at = (before: string, quote: string, now: string) => look(now, quote, selectorOf(before, quote));
    expect(at('Hello there', 'Hello there', 'Hello there')).toMatchObject({ state: 'same', start: 0 });
    expect(at('Harbour news. Updated today.', 'Harbour news', 'Harbour news, by nobody.')).toMatchObject({ state: 'same', start: 0 });
    expect(at('Seen 14 times. The end', 'The end', 'Read by many people: The end')).toMatchObject({ state: 'same', start: 21 });
    expect(at('Hello there', 'Hello there', 'They say Hello there to us').state).toBe('missing');
  });

  it('is nowhere when there is nothing to look for', () => expect(look(REST, ' \u200b ').state).toBe('missing'));
});

describe('similar text', () => {
  it('is found after a small edit, but only when asked for', () => {
    const edited = PASSAGE.replace('small boat', 'little boat');
    const page = `${REST} ${edited} ${REST}`;
    expect(look(page, PASSAGE)).toMatchObject({ state: 'similar', text: edited });
    expect(look(page, PASSAGE, null, false).state).toBe('missing');
  });

  it('may differ in a fifth of its characters and no more', () => {
    const quote = 'abcdefghijklmnopqrstuvwxy';
    const page = (changed: number) => `0000 ${quote.slice(0, 5)}${'#'.repeat(changed)}${quote.slice(5 + changed)} 0000`;
    expect(look(page(5), quote).state).toBe('similar');
    expect(look(page(6), quote).state).toBe('missing');
  });

  it('is not looked for under 20 characters', () => {
    expect(look('x abcdefghijklmnopqr#t x', 'abcdefghijklmnopqrst').state).toBe('similar');
    expect(look('x abcdefghijklmnopq#s x', 'abcdefghijklmnopqrs').state).toBe('missing');
  });

  it('is not a passage that only sounds alike', () => {
    const other = 'The harbour was busy that evening, and everybody saw the large ship arrive.';
    expect(look(`${REST} ${other} ${REST}`, PASSAGE).state).toBe('missing');
  });
});

describe('text that is there more than once', () => {
  const page = `First ${PASSAGE} ${REST} Second ${PASSAGE} End`;

  it('is a tie when nothing is known about its place, also when only similar', () => {
    expect(look(page, PASSAGE)).toEqual({ state: 'tie' });
    expect(look(page, PASSAGE.replace('quiet', 'silent'))).toEqual({ state: 'tie' });
  });

  it('is found by what is around it, also when it moved', () => {
    for (const nth of [1, 2]) {
      const selector = selectorOf(page, PASSAGE, nth);
      const moved = `${REST} ${REST} ${REST} ${page}`;
      const start = nth === 1 ? moved.indexOf(PASSAGE) : moved.lastIndexOf(PASSAGE);
      expect(look(moved, PASSAGE, selector)).toMatchObject({ state: 'same', start });
    }
  });

  it('is found by its position when what is around it is the same', () => {
    const list = Array.from({ length: 30 }, () => 'Read more about this').join(' ');
    const selector = selectorOf(list, 'more', 20);
    expect(look(list, 'more', selector)).toMatchObject({ state: 'same', start: 19 * 21 + 5 });
  });
});

describe('neighbors that are nearly the same', () => {
  const entry = (n: number) => `Train number ${n} leaves from platform ${n % 7} at noon.`;
  const list = [11, 12, 13, 14].map(entry);

  it('are not taken for one that is gone', () => {
    const selector = selectorOf(list.join(' '), entry(12));
    expect(look(list.join(' '), entry(12), selector)).toMatchObject({ state: 'same', text: entry(12) });
    expect(look([...list.slice(0, 1), ...list.slice(2)].map((l) => l.replace('noon', 'dawn')).join(' '), entry(12), selector).state).toBe('missing');
  });

  it('do not hide one that was edited', () => {
    const edited = entry(12).replace('leaves from', 'departs from');
    expect(look([list[0], edited, ...list.slice(2)].join(' '), entry(12), selectorOf(list.join(' '), entry(12)))).toMatchObject({ state: 'similar', text: edited });
  });
});

describe('what is stored about a place', () => {
  it('is 32 characters on each side, or what there is, and survives storage', () => {
    const selector = selectorOf(`Hi. ${PASSAGE} ${REST}`, PASSAGE);
    expect(selector[0]).toMatchObject({ exact: PASSAGE, prefix: 'Hi.' });
    expect(squeeze(selector[0].suffix).text).toHaveLength(32);
    expect(isSelector(JSON.parse(JSON.stringify(selector)))).toBe(true);
  });

  it('is told apart from the layouts of other tools', () => {
    for (const other of [null, {}, [], { quote: 'x', descriptor: { strategy: 'y', content: [] } }, [{ type: 'TextQuoteSelector' }, {}]]) expect(isSelector(other)).toBe(false);
  });
});
