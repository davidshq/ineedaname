// Began as a copy from the Seen extension (know-everything, commit 1f445a4, extension/src/sync/hlc.ts). The two are separate now: change this one freely.
/**
 * Hybrid logical clock (spec: mark-merge, "Hybrid logical clock stamps").
 *
 * A stamp is a string `<wall ms, 15 digits>-<counter, 4 hex digits>-<device id>`.
 * Plain string comparison orders stamps by wall time, then counter, then
 * device id, so merge logic never needs to parse one. Wall time is the larger
 * of the local clock and the last stamp seen, which keeps stamps monotonic when
 * the clock is set backwards or a remote device is ahead.
 */

export type Stamp = string;

/**
 * Device id used for stamps converted from the pre-sync number timestamps.
 * Real device ids are 32 hex characters, so "0" sorts before all of them and a
 * converted stamp orders before any new stamp at the same millisecond.
 */
export const LEGACY_DEVICE = '0';

/** A new device id: a UUID without dashes, since a dash separates stamp parts. */
export function newDeviceId(): string {
  return crypto.randomUUID().replaceAll('-', '');
}

const WALL_DIGITS = 15;
const COUNTER_MAX = 0xffff;
const ONE_YEAR_MS = 365 * 24 * 60 * 60 * 1000;

export interface ParsedStamp {
  wall: number;
  counter: number;
  device: string;
}

export class StampTooFarAheadError extends Error {
  constructor(public readonly stamp: Stamp) {
    super(`Refusing a stamp more than a year ahead of this device's clock: ${stamp}`);
    this.name = 'StampTooFarAheadError';
  }
}

export function formatStamp(wall: number, counter: number, device: string): Stamp {
  if (!Number.isInteger(wall) || wall < 0) throw new Error(`Bad wall time: ${wall}`);
  if (!Number.isInteger(counter) || counter < 0 || counter > COUNTER_MAX) throw new Error(`Bad counter: ${counter}`);
  if (!device || device.includes('-')) throw new Error(`Bad device id: ${device}`);
  return `${String(wall).padStart(WALL_DIGITS, '0')}-${counter.toString(16).padStart(4, '0')}-${device}`;
}

const STAMP_RE = /^(\d{15})-([0-9a-f]{4})-([^-]+)$/;

export function parseStamp(stamp: Stamp): ParsedStamp {
  const m = STAMP_RE.exec(stamp);
  if (!m) throw new Error(`Malformed stamp: ${stamp}`);
  return { wall: Number(m[1]), counter: parseInt(m[2]!, 16), device: m[3]! };
}

export function isStamp(value: unknown): value is Stamp {
  return typeof value === 'string' && STAMP_RE.test(value);
}

export function compareStamps(a: Stamp, b: Stamp): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** The latest of the given stamps, or undefined if none. */
export function maxStamp(...stamps: (Stamp | null | undefined)[]): Stamp | undefined {
  let best: Stamp | undefined;
  for (const s of stamps) if (s != null && (best === undefined || s > best)) best = s;
  return best;
}

/** A stamp for a timestamp written before the clock existed. Orders before any new stamp at the same millisecond. */
export function legacyStamp(ms: number): Stamp {
  return formatStamp(Math.max(0, Math.floor(ms)), 0, LEGACY_DEVICE);
}

function bump(wall: number, counter: number, device: string): Stamp {
  return counter >= COUNTER_MAX ? formatStamp(wall + 1, 0, device) : formatStamp(wall, counter + 1, device);
}

/** The next stamp this device issues, strictly after `lastIssued`. */
export function nextStamp(lastIssued: Stamp | null, wallNow: number, device: string): Stamp {
  const now = Math.floor(wallNow);
  if (lastIssued === null) return formatStamp(now, 0, device);
  const last = parseStamp(lastIssued);
  if (now > last.wall) return formatStamp(now, 0, device);
  return bump(last.wall, last.counter, device);
}

/**
 * Advances the device's clock past a stamp received from elsewhere. Returns the
 * new last-issued stamp; every stamp issued after it orders after `received`.
 * Throws if the received stamp is more than a year ahead of the local clock.
 */
export function receiveStamp(lastIssued: Stamp | null, received: Stamp, wallNow: number, device: string): Stamp {
  const now = Math.floor(wallNow);
  const remote = parseStamp(received);
  if (remote.wall > now + ONE_YEAR_MS) throw new StampTooFarAheadError(received);
  const last = lastIssued === null ? { wall: 0, counter: 0 } : parseStamp(lastIssued);
  const wall = Math.max(now, last.wall, remote.wall);
  if (wall === last.wall && wall === remote.wall) return bump(wall, Math.max(last.counter, remote.counter), device);
  if (wall === last.wall) return bump(wall, last.counter, device);
  if (wall === remote.wall) return bump(wall, remote.counter, device);
  return formatStamp(wall, 0, device);
}
