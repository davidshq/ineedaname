import { describe, expect, it } from 'vitest';
import { archivedAddress, archiveLink } from './archive';

describe('the link to an archived copy', () => {
  it('asks for the day the page was saved, or for the latest', () => {
    const saved = Date.UTC(2014, 4, 3, 23, 30);
    expect(archiveLink('https://example.com/a?id=7&b=2', saved)).toBe('https://web.archive.org/web/20140503/https://example.com/a?id=7&b=2');
    expect(archiveLink('http://example.com/a', null)).toBe('https://web.archive.org/web/http://example.com/a');
  });

  it('leaves out a sign-in token after the #', () => {
    expect(archiveLink('https://example.com/a#access_token=x', null)).toBe('https://web.archive.org/web/https://example.com/a');
  });

  it('is only made for addresses on the web', () => {
    for (const bad of ['javascript:alert(1)', 'file:///a', 'chrome://settings', 'nothing', '']) expect(archiveLink(bad, null)).toBeNull();
  });
});

describe('the address of an archived copy', () => {
  it('gives the page it is of', () => {
    expect(archivedAddress('https://web.archive.org/web/20150602000305/http://example.com/a?id=7')).toBe('http://example.com/a?id=7');
    expect(archivedAddress('https://web.archive.org/web/20150602000305id_/https://example.com/')).toBe('https://example.com/');
    expect(archivedAddress('https://web.archive.org/web/2015/example.com/a')).toBe('http://example.com/a');
  });

  it('is not read from anything else', () => {
    for (const other of [
      'https://example.com/web/2015/http://example.com/', 'https://web.archive.org/web/*/http://example.com/', 'https://web.archive.org/about',
      'https://web.archive.org.example.com/web/2015/http://example.com/', 'https://web.archive.org/web/2015/javascript:alert(1)',
    ]) expect(archivedAddress(other), other).not.toBe('http://example.com/');
    expect(archivedAddress('https://example.com/')).toBeNull();
  });
});
