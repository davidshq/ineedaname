import { expect, it } from 'vitest';
import { snippet } from './snippet';

const TEXT = `${'before '.repeat(30)}needle ${'after '.repeat(40)}`.trim();

it('shows whole words around the match and marks what was cut', () => {
  const s = snippet(TEXT, 'NEEDLE');
  expect(s).toMatch(/^...before /);
  expect(s).toContain('needle');
  expect(s.endsWith('...')).toBe(true);
});

it('keeps a match that follows a long unbroken string, and short text whole', () => {
  expect(snippet(`${'x'.repeat(200)}needle`, 'needle')).toContain('needle');
  expect(snippet('a  short\nneedle', 'needle')).toBe('a short needle');
});
