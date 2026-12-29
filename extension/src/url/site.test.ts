import { describe, expect, it } from 'vitest';
import { blockedBy, siteOf } from './site';

describe('the site of an address', () => {
  it.each([
    ['https://www.example.com/account?id=1', 'example.com'], ['Example.COM', 'example.com'], ['mail.example.com/x', 'mail.example.com'],
    ['http://localhost:3000/a', 'localhost'], ['http://192.168.1.4/', '192.168.1.4'], ['example.com.', 'example.com'], ['www.com', 'www.com'],
  ])('%s is %s', (raw, site) => expect(siteOf(raw)).toBe(site));

  it.each(['', 'not a site', 'word', '123', 'ftp://example.com', 'chrome://settings', 'a..b', 'https://'])('%j is not one', (raw) => expect(siteOf(raw)).toBeNull());
});

describe('a blocked site', () => {
  it('covers its own name and those below it, with or without www', () => {
    for (const address of ['https://example.com/a', 'http://www.example.com', 'https://mail.example.com/x']) {
      expect(blockedBy(address, ['other.example', 'example.com'])).toEqual(['example.com']);
    }
  });

  it('does not cover similar names or the name above it', () => {
    expect(blockedBy('https://notexample.com', ['example.com'])).toEqual([]);
    expect(blockedBy('https://example.com', ['mail.example.com'])).toEqual([]);
    expect(blockedBy('chrome://settings', ['example.com'])).toEqual([]);
  });
});
