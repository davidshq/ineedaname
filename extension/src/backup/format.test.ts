import { describe, expect, it } from 'vitest';
import { makeLibrary } from '../../tests/support/generate';
import { blankPageDetails } from '../store/upgrade';
import { BackupFileError, openBackup, writeBackup } from './format';

const AT = Date.UTC(2026, 0, 2, 3, 4, 5);
const text = async (b: Blob) => new Response(b.stream().pipeThrough(new DecompressionStream('gzip'))).text();
const reasonFor = (file: Blob) => openBackup(file).then(() => 'opened', (e: unknown) => (e instanceof BackupFileError ? e.reason : e));

async function resign(lines: string[]): Promise<Blob> {
  const body = lines.join('\n') + '\n';
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(body)));
  const sha256 = Array.from(digest, (b) => b.toString(16).padStart(2, '0')).join('');
  return new Blob([body, JSON.stringify({ end: true, sha256 }), '\n']);
}

describe('backup files', () => {
  it('round trip exactly, deletion records and odd characters included', async () => {
    const data = makeLibrary(300, 200);
    const [first, second] = data.pages;
    if (!first || !second) throw new Error('empty');
    first.title = 'Line\nbreak \u2028 "quotes" \ud83d\udc4d \ud800 caf\u00e9';
    second.deleted = second.stamps.title;
    data.settings = { privateByDefault: false, autoBackup: false, blockedSites: ['example.com'] };
    const opened = await openBackup(await writeBackup(data, AT));
    expect(opened).toEqual({ createdAt: AT, counts: { pages: 299, annotations: 200, collections: 9 }, data });
  });

  it('round trip an empty library', async () => {
    const data = { ...makeLibrary(0), collections: [] };
    expect((await openBackup(await writeBackup(data, AT))).data).toEqual(data);
  });

  it('open after a cloud tool has unzipped them', async () => {
    const data = makeLibrary(3);
    expect((await openBackup(new Blob([await text(await writeBackup(data, AT))]))).data).toEqual(data);
  });

  it('are refused when cut short, wherever the cut is', async () => {
    const file = await writeBackup(makeLibrary(200), AT);
    for (const part of [0.1, 0.5, 0.9]) expect(await reasonFor(file.slice(0, file.size * part))).toBe('damaged');
    expect(await reasonFor(file.slice(0, file.size - 1))).toBe('damaged');
    const lines = (await text(file)).split('\n');
    expect(await reasonFor(new Blob([lines.slice(0, 50).join('\n') + '\n']))).toBe('damaged');
  });

  it('are refused when altered', async () => {
    const plain = await text(await writeBackup(makeLibrary(5), AT));
    expect(await reasonFor(new Blob([plain.replace('site1.example', 'site9.example')]))).toBe('damaged');
  });

  it('are refused when a record has the wrong shape, even with a valid checksum', async () => {
    const lines = (await text(await writeBackup(makeLibrary(2), AT))).trimEnd().split('\n').slice(0, -1);
    expect(await reasonFor(await resign(lines))).toBe('opened');
    expect(await reasonFor(await resign(lines.map((l) => l.replace('"private":true', '"private":"yes"'))))).toBe('damaged');
  });

  it('from version 1 open with the newer fields empty', async () => {
    const data = makeLibrary(3, 2);
    for (const p of data.pages) Object.assign(p, blankPageDetails());
    const older = structuredClone(data);
    const strip = (r: { stamps: object }, fields: string[]) => fields.forEach((f) => { Reflect.deleteProperty(r, f); Reflect.deleteProperty(r.stamps, f); });
    older.pages.forEach((p) => strip(p, Object.keys(blankPageDetails())));
    older.annotations.forEach((a) => strip(a, ['collections']));
    older.collections.forEach((c) => strip(c, ['parent']));
    const lines = (await text(await writeBackup(older, AT))).trimEnd().split('\n').slice(0, -1);
    expect(await reasonFor(await resign(lines))).toBe('damaged');
    const first = lines.map((l) => l.replace('"version":2', '"version":1'));
    expect((await openBackup(await resign(first))).data).toEqual(data);
    expect(await reasonFor(await resign(first.map((l) => l.replace(/"stamps":\{[^}]*\}/, '"stamps":{}'))))).toBe('damaged');
  });

  it('from before sites could be blocked open with the other settings, and none blocked', async () => {
    const data = makeLibrary(1);
    data.settings = { privateByDefault: false, autoBackup: false, blockedSites: [] };
    const lines = (await text(await writeBackup(data, AT))).trimEnd().split('\n').slice(0, -1);
    const older = lines.map((l) => l.replace(',"blockedSites":[]', ''));
    expect(older).not.toEqual(lines);
    expect((await openBackup(await resign(older))).data).toEqual(data);
    expect(await reasonFor(await resign(lines.map((l) => l.replace('"blockedSites":[]', '"blockedSites":[1]'))))).toBe('damaged');
  });

  it('are refused when made by a newer version, with advice', async () => {
    const plain = await text(await writeBackup(makeLibrary(1), AT));
    const newer = new Blob([plain.replace('"version":2', '"version":3')]);
    expect(await reasonFor(newer)).toBe('newer');
    await expect(openBackup(newer)).rejects.toThrow('Update the extension');
  });

  it('are told apart from other files', async () => {
    for (const other of ['', 'hello', '{"a":1}\n', '[1]']) expect(await reasonFor(new Blob([other]))).toBe('not-a-backup');
  });
});
