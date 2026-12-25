/**
 * Downloads the user's bookmarks, with highlights, from Diigo's API. Run it with:
 *   npm run diigo-download -- <most requests to make this time>
 * Saves each answer as it came in imports/diigo-api/bookmarks, and continues where it stopped.
 * The user name, password and key come from .env in the root of the repo, which git ignores, and are
 * never printed or saved elsewhere.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';

const API = 'https://www.diigo.com/api/v2/bookmarks';
/** The most that Diigo gives in one answer. */
export const COUNT = 100;
/** Diigo publishes no limit. A user found one of about 7 seconds in 2010. */
const WAIT_MS = 7_000;

export interface Login {
  user: string;
  password: string;
  key: string;
}
export interface Answer {
  status: number;
  body: string;
  /** Headers that say something about limits. */
  limits: string[];
}

/**
 * Asks with curl, because Diigo's bot check refuses Node's own client. The login goes in through standard
 * input, as other programs can see arguments. Redirects are not followed, so it goes to no other address.
 */
export async function ask(login: Login, start: number, api = API): Promise<Answer> {
  const quote = (s: string) => `"${s.replaceAll('\\', '\\\\').replaceAll('"', '\\"')}"`;
  const query = new URLSearchParams({ key: login.key, user: login.user, start: String(start), count: String(COUNT), filter: 'all' });
  // -q ignores the user's own curl settings, which could turn redirects on. It has to come first.
  // The body goes to standard output, and the status and headers to standard error.
  const curl = spawn('curl', ['-q', '-sS', '--max-time', '60', '--user-agent', 'bookmark-export', '--config', '-', '--write-out', '%{stderr}%{http_code} %{header_json}']);
  let [body, about] = ['', ''];
  curl.stdout.setEncoding('utf8').on('data', (text: string) => (body += text));
  curl.stderr.setEncoding('utf8').on('data', (text: string) => (about += text));
  const ended = new Promise<number | null>((resolve, reject) => curl.on('error', reject).on('close', resolve));
  curl.stdin.end(`url = ${quote(`${api}?${query}`)}\nuser = ${quote(`${login.user}:${login.password}`)}\n`);
  if ((await ended) !== 0) throw new Error(`curl could not get an answer: ${about.split('\n')[0]}`);
  const headers: unknown = JSON.parse(about.slice(4));
  return {
    status: Number(about.slice(0, 3)),
    body,
    limits: Object.entries(headers ?? {}).filter(([name]) => /rate|limit|retry/i.test(name)).map(([name, value]) => `${name}: ${String(value)}`),
  };
}

function hide(text: string, login: Login): string {
  return Object.values(login).reduce((t: string, secret: string) => t.replaceAll(secret, '(hidden)'), text);
}

/** The bookmarks in an answer, or null if it is not a list of them. */
export function readAnswer(body: string): { url: string; annotations: unknown[] }[] | null {
  let value: unknown;
  try {
    value = JSON.parse(body);
  } catch {
    return null; // Reported by the caller, with the start of the answer.
  }
  const isBookmark = (v: unknown) =>
    typeof v === 'object' && v !== null && 'url' in v && typeof v.url === 'string' && 'annotations' in v && Array.isArray(v.annotations);
  return Array.isArray(value) && value.every(isBookmark) ? value : null;
}

/** Makes up to `most` requests, one at a time. Stops at the first answer that is not a list of bookmarks. */
export async function download(o: {
  login: Login;
  folder: string;
  most: number;
  print: (line: string) => void;
  ask?: (login: Login, start: number) => Promise<Answer>;
  wait?: () => Promise<unknown>;
}): Promise<'complete' | 'more'> {
  const { login, folder, most, print, ask: get = ask, wait = () => pause(WAIT_MS) } = o;
  fs.mkdirSync(folder, { recursive: true });
  for (let start = 0, asked = 0; ; start += COUNT) {
    const file = path.join(folder, `${String(start).padStart(6, '0')}.json`);
    let bookmarks = fs.existsSync(file) ? readAnswer(fs.readFileSync(file, 'utf8')) : null;
    if (!bookmarks) {
      if (asked === most) return 'more';
      if (asked++) await wait();
      const { status, body, limits } = await get(login, start);
      bookmarks = status === 200 ? readAnswer(body) : null;
      if (!bookmarks) {
        const text = hide(body.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim(), login).slice(0, 200);
        throw new Error(`Stopped at ${start}: Diigo answered ${status}${status === 400 ? ', which can mean too many requests' : ''}. ${[text, ...limits].join(' | ')}`);
      }
      // Only an empty answer is the end: a short one could come from the middle. It is not saved, so the next run asks again.
      if (!bookmarks.length) return 'complete';
      // Renamed when whole, so that a file that is there is always complete.
      fs.writeFileSync(`${file}.part`, body, { mode: 0o600 });
      fs.renameSync(`${file}.part`, file);
      print(`${start}: ${bookmarks.length} bookmarks, ${bookmarks.reduce((n, b) => n + b.annotations.length, 0)} highlights${limits.length ? ` | ${limits.join(' | ')}` : ''}`);
    }
  }
}

/** A setting from .env. The message names the setting, never its value. */
export function setting(name: string, from: NodeJS.ProcessEnv): string {
  const value = from[name]?.trim();
  if (!value) throw new Error(`Fill in ${name} in .env, in the root of the repo.`);
  return value;
}

if (import.meta.main) {
  try {
    const most = Number(process.argv[2]);
    if (!Number.isInteger(most) || most < 1) throw new Error('Say how many requests to make at most, such as 15.');
    const login = { user: setting('DIIGO_USER', process.env), password: setting('DIIGO_PASSWORD', process.env), key: setting('DIIGO_API_KEY', process.env) };
    const folder = path.resolve(import.meta.dirname, '../../imports/diigo-api/bookmarks');
    const result = await download({ login, folder, most, print: console.log });
    console.log(result === 'complete' ? 'Everything is downloaded.' : 'Stopped at the number you gave. Run it again to continue.');
  } catch (error) {
    console.error(error instanceof Error ? error.message : 'Something went wrong.');
    process.exitCode = 1;
  }
}
