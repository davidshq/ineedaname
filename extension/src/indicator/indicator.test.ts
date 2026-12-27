import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PageRecord } from '../store/types';
import { iconImages, iconPixels } from './icon';
import { refreshTab } from './refresh';

describe('the icon', () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  it.each([16, 32, 48])('differs in shape, not only color, at %i px', (size) => {
    const middle = (size * Math.floor(size * 0.35) + Math.floor(size / 2)) * 4 + 3;
    expect(iconPixels(false, size)[middle]).toBe(0);
    expect(iconPixels(true, size)[middle]).toBe(255);
  });

  it('is drawn once for each state, and not mixed up', () => {
    const draw = vi.fn();
    vi.stubGlobal('ImageData', class { constructor(readonly data: Uint8ClampedArray, readonly width: number) { draw(); } });
    for (const saved of [true, false, true, false]) {
      expect(iconImages(saved)[16]?.data).toEqual(iconPixels(saved, 16));
    }
    expect(draw).toHaveBeenCalledTimes(6);
  });
});

describe('refreshing a tab', () => {
  const library = { getPage: async (key: string) => (key === 'example.com/saved' ? ({} as PageRecord) : undefined) };

  it('settles on the page the tab ends up on', async () => {
    const urls = ['https://example.com/saved', 'https://example.com/other', 'https://example.com/other'];
    const shown: boolean[] = [];
    await refreshTab({ library, tabUrl: async () => urls.shift() ?? null, show: async (_t, saved) => void shown.push(saved) }, 1);
    expect(shown).toEqual([true, false]);
  });

  it('shows pages that cannot be saved as not saved, and ignores closed tabs', async () => {
    const shown: boolean[] = [];
    const show = async (_t: number, saved: boolean) => void shown.push(saved);
    await refreshTab({ library, tabUrl: async () => 'chrome://settings', show }, 1);
    await refreshTab({ library, tabUrl: async () => null, show }, 1);
    expect(shown).toEqual([false]);
  });
});
