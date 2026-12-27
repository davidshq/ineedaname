// Began as a copy from the Seen extension (know-everything, commit 1f445a4, extension/src/sync/hlc.test.ts). The two are separate now: change this one freely.
import { describe, expect, it } from 'vitest';
import {
  StampTooFarAheadError,
  compareStamps,
  formatStamp,
  isStamp,
  legacyStamp,
  maxStamp,
  nextStamp,
  parseStamp,
  receiveStamp,
} from './hlc';

const A = 'device-a'.replace('-', '');
const B = 'deviceb';
const T = 1_700_000_000_000;

describe('stamp format', () => {
  it('round-trips through format and parse', () => {
    const s = formatStamp(T, 7, A);
    expect(s).toBe(`00${T}-0007-${A}`);
    expect(parseStamp(s)).toEqual({ wall: T, counter: 7, device: A });
    expect(isStamp(s)).toBe(true);
    expect(isStamp('nope')).toBe(false);
    expect(isStamp(T)).toBe(false);
  });

  it('rejects a device id containing the separator', () => {
    expect(() => formatStamp(T, 0, 'a-b')).toThrow();
  });

  it('orders by wall, then counter, then device, as plain strings', () => {
    const table: [string, string][] = [
      [formatStamp(T, 0, A), formatStamp(T + 1, 0, A)],
      [formatStamp(T, 5, A), formatStamp(T + 1, 0, A)],
      [formatStamp(T, 0, A), formatStamp(T, 1, A)],
      [formatStamp(T, 0xfffe, A), formatStamp(T, 0xffff, A)],
      [formatStamp(T, 0, A), formatStamp(T, 0, B)],
      [legacyStamp(T), formatStamp(T, 0, A)],
      [formatStamp(999, 0, A), formatStamp(1000, 0, A)],
    ];
    for (const [lo, hi] of table) {
      expect(compareStamps(lo, hi), `${lo} < ${hi}`).toBe(-1);
      expect(compareStamps(hi, lo)).toBe(1);
      expect(lo < hi).toBe(true);
    }
    expect(compareStamps(formatStamp(T, 0, A), formatStamp(T, 0, A))).toBe(0);
  });

  it('picks the max stamp ignoring nulls', () => {
    expect(maxStamp(null, formatStamp(T, 1, A), undefined, formatStamp(T, 0, B))).toBe(formatStamp(T, 1, A));
    expect(maxStamp(null, undefined)).toBeUndefined();
  });
});

describe('nextStamp', () => {
  it('starts at the wall clock with counter zero', () => {
    expect(nextStamp(null, T, A)).toBe(formatStamp(T, 0, A));
  });

  it('increments the counter within one millisecond', () => {
    const s1 = nextStamp(null, T, A);
    const s2 = nextStamp(s1, T, A);
    const s3 = nextStamp(s2, T, A);
    expect([s1, s2, s3]).toEqual([formatStamp(T, 0, A), formatStamp(T, 1, A), formatStamp(T, 2, A)]);
    expect(s1 < s2 && s2 < s3).toBe(true);
  });

  it('resets the counter when the wall clock advances', () => {
    const s1 = nextStamp(formatStamp(T, 9, A), T + 1, A);
    expect(s1).toBe(formatStamp(T + 1, 0, A));
  });

  it('stays monotonic when the clock is set backwards', () => {
    const last = formatStamp(T, 3, A);
    const s = nextStamp(last, T - 60_000, A);
    expect(s).toBe(formatStamp(T, 4, A));
    expect(s > last).toBe(true);
  });

  it('rolls the counter into the wall time on overflow', () => {
    expect(nextStamp(formatStamp(T, 0xffff, A), T, A)).toBe(formatStamp(T + 1, 0, A));
  });

  it('gives two devices a definite order at equal time and counter', () => {
    const a = nextStamp(null, T, A);
    const b = nextStamp(null, T, B);
    expect(a).not.toBe(b);
    expect(compareStamps(a, b)).toBe(-1);
  });
});

describe('receiveStamp', () => {
  it('advances past a remote stamp whose clock is ahead', () => {
    const remote = formatStamp(T + 5_000, 2, B);
    const last = receiveStamp(formatStamp(T, 1, A), remote, T, A);
    expect(last).toBe(formatStamp(T + 5_000, 3, A));
    expect(nextStamp(last, T, A) > remote).toBe(true);
  });

  it('keeps counting from the local stamp when it is the latest', () => {
    const last = receiveStamp(formatStamp(T + 10, 4, A), formatStamp(T, 9, B), T, A);
    expect(last).toBe(formatStamp(T + 10, 5, A));
  });

  it('takes the larger counter when wall times tie', () => {
    const last = receiveStamp(formatStamp(T, 4, A), formatStamp(T, 9, B), T - 100, A);
    expect(last).toBe(formatStamp(T, 10, A));
  });

  it('uses the wall clock when it is ahead of both', () => {
    expect(receiveStamp(formatStamp(T, 4, A), formatStamp(T, 9, B), T + 50, A)).toBe(formatStamp(T + 50, 0, A));
  });

  it('works with no stamp issued yet', () => {
    expect(receiveStamp(null, formatStamp(T, 2, B), T - 1, A)).toBe(formatStamp(T, 3, A));
  });

  it('refuses a stamp more than a year ahead', () => {
    const far = formatStamp(T + 366 * 24 * 3600 * 1000, 0, B);
    expect(() => receiveStamp(null, far, T, A)).toThrow(StampTooFarAheadError);
    const near = formatStamp(T + 364 * 24 * 3600 * 1000, 0, B);
    expect(() => receiveStamp(null, near, T, A)).not.toThrow();
  });
});
