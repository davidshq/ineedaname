// @vitest-environment node
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { COUNT, ask, download, setting, type Answer } from './diigo-download';

const login = { user: 'made-up-user', password: 'made "up" \\ pass', key: 'made-up-key' };
let folder: string;
let lines: string[];
let starts: number[];
let events: string[];

beforeEach(() => {
  folder = fs.mkdtempSync(path.join(os.tmpdir(), 'diigo-download-'));
  [lines, starts, events] = [[], [], []];
});
afterEach(() => fs.rmSync(folder, { recursive: true }));

/** A made-up Diigo with this many bookmarks, that can fail at one of them. */
const diigo = (total: number, fail?: { at: number; answer: Answer }) => async (_: unknown, start: number): Promise<Answer> => {
  starts.push(start);
  events.push('ask');
  if (fail?.at === start) return fail.answer;
  const list = Array.from({ length: Math.max(0, Math.min(COUNT, total - start)) }, (_, i) => ({ url: `https://example.com/${start + i}`, annotations: [{ content: 'Private words' }] }));
  return { status: 200, body: JSON.stringify(list), limits: [] };
};
const run = (get: ReturnType<typeof diigo>, most = 100) =>
  download({ login, folder, most, print: (l) => lines.push(l), ask: get, wait: async () => events.push('wait') });
const urls = () => fs.readdirSync(folder).sort().flatMap((f) => (JSON.parse(fs.readFileSync(path.join(folder, f), 'utf8')) as { url: string }[]).map((b) => b.url));

it('continues after a stop, and ends up complete and without repeats', async () => {
  expect(await run(diigo(250), 2)).toBe('more');
  expect(await run(diigo(250), 2)).toBe('complete');
  // The last request finds nothing more, and is the only one that is made again.
  expect(starts).toEqual([0, 100, 200, 300]);
  expect(await run(diigo(250))).toBe('complete');
  expect(starts).toEqual([0, 100, 200, 300, 300]);
  expect(urls()).toEqual(Array.from({ length: 250 }, (_, i) => `https://example.com/${i}`));
  expect(lines[2]).toBe('200: 50 bookmarks, 50 highlights');
});

it('ends when the total is a whole number of answers', async () => {
  expect(await run(diigo(200))).toBe('complete');
  expect(starts).toEqual([0, 100, 200]);
});

it('goes on after a short answer, and asks again where one was empty', async () => {
  const short = { status: 200, body: JSON.stringify([{ url: 'https://example.com/100', annotations: [] }]), limits: [] };
  expect(await run(diigo(300, { at: 100, answer: short }))).toBe('complete');
  expect(starts).toEqual([0, 100, 200, 300]);
  fs.rmSync(path.join(folder, '000200.json'));
  await run(diigo(300, { at: 200, answer: { status: 200, body: '[]', limits: [] } }));
  expect(fs.readdirSync(folder)).toEqual(['000000.json', '000100.json']);
  await run(diigo(300));
  expect(fs.readdirSync(folder)).toHaveLength(3);
});

it('waits before every request but the first', async () => {
  await run(diigo(250));
  expect(events).toEqual(['ask', 'wait', 'ask', 'wait', 'ask', 'wait', 'ask']);
});

it('stops at the first problem, saves nothing of it, and continues from there', async () => {
  const refused = { status: 400, body: `<p>API Limit Exceeded for ${login.user} ${login.key}</p>`, limits: ['retry-after: 9'] };
  await expect(run(diigo(250, { at: 100, answer: refused }))).rejects.toThrow('Stopped at 100: Diigo answered 400, which can mean too many requests. API Limit Exceeded for (hidden) (hidden) | retry-after: 9');
  expect(starts).toEqual([0, 100]);
  for (const body of ['<p>hello</p>', '{}', '[{}]']) await expect(run(diigo(250, { at: 100, answer: { status: 200, body, limits: [] } }))).rejects.toThrow('Stopped at 100');
  expect(fs.readdirSync(folder)).toEqual(['000000.json']);
  await run(diigo(250));
  expect(urls()).toHaveLength(250);
});

it('sends the login to Diigo only, and prints nothing private', async () => {
  fs.writeFileSync(path.join(folder, '.curlrc'), 'location');
  vi.stubEnv('CURL_HOME', folder);
  const asked: http.IncomingMessage[] = [];
  const server = http.createServer((request, response) => {
    asked.push(request);
    response.writeHead(302, { location: '/elsewhere', 'X-RateLimit-Remaining': '5' }).end('caf\u00e9');
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const answer = await ask(login, 300, `http://127.0.0.1:${(server.address() as AddressInfo).port}/b`);
  server.close();
  vi.unstubAllEnvs();
  expect(answer).toEqual({ status: 302, body: 'caf\u00e9', limits: ['x-ratelimit-remaining: 5'] });
  expect(asked).toHaveLength(1);
  expect(asked[0]?.url).toBe('/b?key=made-up-key&user=made-up-user&start=300&count=100&filter=all');
  expect(asked[0]?.headers.authorization).toBe(`Basic ${btoa(`${login.user}:${login.password}`)}`);
  await run(diigo(50));
  for (const secret of [...Object.values(login), 'Private', 'example.com']) expect(lines.join('\n')).not.toContain(secret);
});

it('names a setting that is missing, and not the ones that are there', () => {
  expect(setting('A', { A: ' x ' })).toBe('x');
  for (const A of [undefined, '', ' ']) expect(() => setting('A', { A, B: 'made-up-pass' })).toThrow(/^Fill in A in \.env, in the root of the repo\.$/);
});
