import { describe, expect, it } from 'vitest';
import { noticeFor, visitNote, type Shown } from './say';

const shown: Shown = { as: 'itself', address: 'https://old.example.com/', status: null, found: 0, total: 7, finished: true };
const say = (over: Partial<Shown>) => noticeFor({ ...shown, ...over });

describe('the sentence above the highlights', () => {
  it('is not there when a highlight is found, or while looking', () => {
    expect(say({ found: 1 })).toBeNull();
    expect(say({ finished: false })).toBeNull();
    expect(say({ as: 'moved', finished: false })).toBeNull();
  });

  it('offers the new address only where a highlight was found', () => {
    expect(say({ as: 'moved', found: 5 })).toMatchObject({ offer: true, archive: false, text: 'You saved this page under another address. 5 of its 7 highlights are here. The saved address: https://old.example.com/' });
    expect(say({ as: 'moved', found: 7 })?.text).toContain('All its 7 highlights are here.');
    for (const other of [say({ as: 'moved' }), say({}), say({ status: 404 }), say({ as: 'copy', found: 5 }), say({ as: 'moved', found: 5, status: 404 })]) expect(other).toMatchObject({ offer: false });
  });

  it.each([404, 410])('calls a page gone for %i', (status) => {
    expect(say({ status, finished: false })).toMatchObject({ short: 'Page gone', archive: true });
  });

  it.each([403, 429, 500, 503])('does not call it gone for %i', (status) => {
    const notice = say({ status });
    expect(notice).toMatchObject({ archive: true });
    expect(`${notice?.short} ${notice?.text}`).not.toMatch(/gone/i);
    expect(notice?.text).toContain('may be temporary');
  });

  it('says when nothing is left, for one highlight and for several', () => {
    expect(say({})?.text).toMatch(/^None of its 7 highlights are on this page now\./);
    expect(say({ total: 1 })?.text).toMatch(/^Its highlight is not on this page now\./);
    expect(say({ as: 'moved' })?.text).toBe('The address you saved now leads here. None of its 7 highlights are on this page. The saved address: https://old.example.com/');
  });
});

it('the note in the library has the date and what was wrong', () => {
  const visit = { key: 'a', at: Date.UTC(2026, 11, 27, 12), leadsTo: null, address: 'https://new.example.com/', found: 0, dismissed: false };
  expect(visitNote({ ...visit, state: 'gone', status: 410 })).toMatch(/2026.*this page was gone \(410\)\.$/);
  expect(visitNote({ ...visit, state: 'moved', status: null })).toMatch(/this address led to another: https:\/\/new\.example\.com\/$/);
});
