import { expect, it } from 'vitest';
import { addressToSave, webAddress } from './address';

it('allows only web addresses as links', () => {
  expect(webAddress('https://example.com/a')).toBe('https://example.com/a');
  for (const bad of ['javascript:alert(1)', 'data:text/html,x', 'file:///etc/passwd', '']) expect(webAddress(bad)).toBeNull();
});

it('drops tokens after the # and keeps ordinary anchors', () => {
  expect(addressToSave('https://example.com/a#access_token=abc&x=1')).toBe('https://example.com/a');
  expect(addressToSave('https://example.com/a?code=7#history')).toBe('https://example.com/a?code=7#history');
  expect(addressToSave('https://example.com/a?token=7')).toBe('https://example.com/a?token=7');
});
