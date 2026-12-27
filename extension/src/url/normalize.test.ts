// Began as a copy from the Seen extension (know-everything, commit 1f445a4, extension/src/url/normalize.test.ts). The two are separate now: change this one freely.
import { describe, expect, it } from 'vitest';
import { KEY_VERSION, TRACKING_PARAMS, TRACKING_PREFIXES, isMarkable, normalizeUrl, storableUrl } from './normalize';

describe('normalized page key', () => {
  const same: [string, string, string][] = [
    ['scheme and www', 'http://www.example.com/a', 'https://example.com/a'],
    ['anchor fragment and trailing slash', 'https://example.com/a/#section', 'https://example.com/a'],
    ['text fragment', 'https://example.com/a#:~:text=hello%20world', 'https://example.com/a'],
    ['credential fragment', 'https://example.com/a#access_token=abc&state=1', 'https://example.com/a'],
    ['credential in a route fragment', 'https://example.com/a#/cb?id_token=abc', 'https://example.com/a'],
    ['empty route fragment', 'https://example.com/a#/', 'https://example.com/a'],
    ['route fragment trailing slash', 'https://example.com/#/inbox/', 'https://example.com/#/inbox'],
    ['text directive after a route', 'https://example.com/#/inbox:~:text=x', 'https://example.com/#/inbox'],
    ['tracking parameters', 'https://example.com/a?utm_source=x&id=7', 'https://example.com/a?id=7'],
    ['query parameter order', 'https://example.com/a?x=1&y=2', 'https://example.com/a?y=2&x=1'],
    ['host case', 'https://EXAMPLE.com/a', 'https://example.com/a'],
    ['default https port', 'https://example.com:443/a', 'https://example.com/a'],
    ['default http port', 'http://example.com:80/a', 'https://example.com/a'],
    ['root with and without slash', 'https://example.com/', 'https://example.com'],
    ['userinfo', 'https://user:pw@example.com/a', 'https://example.com/a'],
  ];
  it.each(same)('matches: %s', (_name, a, b) => {
    expect(normalizeUrl(a)).not.toBeNull();
    expect(normalizeUrl(a)).toBe(normalizeUrl(b));
  });

  const different: [string, string, string][] = [
    ['meaningful query value', 'https://example.com/a?id=7', 'https://example.com/a?id=8'],
    ['different path', 'https://example.com/a', 'https://example.com/b'],
    ['different host', 'https://example.com/a', 'https://example.org/a'],
    ['non-default port', 'https://example.com:8443/a', 'https://example.com/a'],
    ['unknown parameter kept', 'https://example.com/a?ref=x', 'https://example.com/a'],
    ['hash route', 'https://example.com/#/inbox', 'https://example.com/#/settings'],
    ['hash route vs bare page', 'https://example.com/#/inbox', 'https://example.com/'],
    ['hashbang route', 'https://example.com/#!/inbox', 'https://example.com/#!/settings'],
    ['path case', 'https://example.com/A', 'https://example.com/a'],
  ];
  it.each(different)('differs: %s', (_name, a, b) => {
    expect(normalizeUrl(a)).not.toBe(normalizeUrl(b));
  });

  it('is deterministic across calls', () => {
    const u = 'https://www.Example.com/a/?b=2&a=1&utm_medium=z#frag';
    expect(normalizeUrl(u)).toBe(normalizeUrl(u));
    expect(normalizeUrl(u)).toBe('example.com/a?a=1&b=2');
  });

  it('keeps a route fragment after the query', () => {
    expect(normalizeUrl('https://www.example.com/app/?b=2&a=1#/inbox/42')).toBe('example.com/app?a=1&b=2#/inbox/42');
  });
});

describe('tracking parameters', () => {
  const base = 'https://example.com/a?id=7';
  it.each(TRACKING_PARAMS)('strips %s', (param) => {
    expect(normalizeUrl(`${base}&${param}=abc`)).toBe(normalizeUrl(base));
  });
  it.each(TRACKING_PREFIXES)('strips any parameter starting with %s', (prefix) => {
    expect(normalizeUrl(`${base}&${prefix}anything=abc`)).toBe(normalizeUrl(base));
  });
  it('strips tracking parameters regardless of case', () => {
    expect(normalizeUrl(`${base}&UTM_Source=x&FbClid=y`)).toBe(normalizeUrl(base));
  });
});

describe('unmarkable URLs', () => {
  const unmarkable = [
    'chrome://extensions',
    'chrome-extension://abcdefghijklmnopabcdefghijklmnop/popup.html',
    'about:blank',
    'file:///home/me/a.html',
    'javascript:alert(1)',
    'data:text/html,hi',
    'edge://settings',
    'not a url',
    '',
  ];
  it.each(unmarkable)('has no key: %s', (u) => {
    expect(normalizeUrl(u)).toBeNull();
    expect(isMarkable(u)).toBe(false);
  });

  it('does not throw on unparseable input', () => {
    expect(() => normalizeUrl('http://')).not.toThrow();
    expect(normalizeUrl('http://')).toBeNull();
  });

  it('marks ordinary pages markable', () => {
    expect(isMarkable('https://example.com/a')).toBe(true);
  });
});

describe('key version', () => {
  it('is defined for rekey migrations', () => {
    expect(KEY_VERSION).toBe(2);
  });
});

describe('storable URL', () => {
  it.each([
    ['https://example.com/a#access_token=abc', 'https://example.com/a'],
    ['https://example.com/a#/cb?id_token=abc', 'https://example.com/a'],
    ['https://example.com/a#section', 'https://example.com/a'],
    ['https://example.com/a#:~:text=hi', 'https://example.com/a'],
    ['https://example.com/a?x=1#/inbox/', 'https://example.com/a?x=1#/inbox'],
  ])('%s -> %s', (raw, stored) => {
    expect(storableUrl(raw)).toBe(stored);
  });

  it('returns unparseable input unchanged', () => {
    expect(storableUrl('not a url')).toBe('not a url');
  });
});
