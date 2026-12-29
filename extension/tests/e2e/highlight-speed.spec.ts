/** The limits in the page-highlighting spec. Its name has full-size in it, so that it runs with nothing beside it. */
import { makeLibrary } from '../support/generate';
import { expect, restore, tabIdFor, test } from './fixtures';

const PAGE = 'https://example.com/long';

test('a full-size page with 500 highlights stays responsive, and nothing is sent', async ({ context }) => {
  const words = makeLibrary(0, 0);
  const base = makeLibrary(1, 500);
  const [page, sample] = [base.pages[0], base.annotations[0]];
  if (!page || !sample) throw new Error('empty');
  // 100,000 characters: every other quote is on the page, the rest are not.
  const quotes = base.annotations.map((a) => a.quote);
  const there = quotes.filter((_, i) => i % 2 === 0);
  const body = there.map((q) => `<p>${q.slice(0, 200)} <em>${q.slice(200)}</em></p>`).join('') + `<p>${'filler words to make it long '.repeat(900)}</p>`;
  await restore(context, {
    ...words,
    pages: [{ ...page, url: PAGE, key: 'example.com/long' }],
    annotations: base.annotations.map((a) => ({ ...a, pageKey: 'example.com/long', selector: null })),
  });
  await context.route('https://example.com/**', (route) => route.fulfill({ contentType: 'text/html', body: `<title>Long</title>${body}` }));
  const requests: string[] = [];
  context.on('request', (r) => { if (!r.url().startsWith('chrome-extension:') && r.url() !== PAGE) requests.push(r.url()); });

  const site = await context.newPage();
  await site.addInitScript(() => {
    const pauses = { longest: 0, drawnAt: 0 };
    Object.assign(window, { pauses });
    let last = performance.now();
    let ready = 0;
    document.addEventListener('DOMContentLoaded', () => { ready = last = performance.now(); });
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => {
      const now = performance.now();
      if (ready) pauses.longest = Math.max(pauses.longest, now - last);
      last = now;
      if (!pauses.drawnAt && (CSS.highlights.get('ineedaname')?.size ?? 0) >= 250) pauses.drawnAt = now - ready;
      port2.postMessage(0);
    };
    port2.postMessage(0);
  });
  await site.goto(PAGE);
  // Until the pauses are read, nothing here may ask the page for much, as that would be measured too.
  await site.waitForFunction(() => (window as unknown as { pauses: { drawnAt: number } }).pauses.drawnAt > 0, null, { polling: 200 });
  const id = await tabIdFor(context, PAGE);
  await context.serviceWorkers()[0]?.evaluate((id) => chrome.tabs.sendMessage(id, { type: 'open-panel' }), id);
  const firstState = () => document.querySelector('ineedaname-highlights')?.shadowRoot?.querySelector('.state')?.textContent;
  await expect.poll(() => site.evaluate(firstState), { timeout: 40_000, intervals: [500] }).toBe('No longer on this page');
  const { longest, drawnAt } = await site.evaluate(() => (window as unknown as { pauses: { longest: number; drawnAt: number } }).pauses);
  console.log(`longest pause ${Math.round(longest)} ms, drawn after ${Math.round(drawnAt)} ms`);
  expect((await site.locator('body').innerText()).length).toBeGreaterThan(100_000);
  await expect(site.getByRole('listitem')).toHaveCount(500);
  expect(drawnAt).toBeGreaterThan(0);
  expect(drawnAt).toBeLessThan(2000);
  expect(longest).toBeLessThan(100);
  expect(requests).toEqual([]);
});
