import type { Library } from '../store/library';
import { normalizeUrl } from '../url/normalize';

export interface IndicatorDeps {
  library: Pick<Library, 'getPage'>;
  /** The tab's current address, or null if it has closed. */
  tabUrl(tabId: number): Promise<string | null>;
  show(tabId: number, saved: boolean): Promise<void>;
}

/**
 * Shows whether a tab's page is saved. The page can change while the lookup
 * runs, so it repeats until the address it showed is still the current one.
 */
export async function refreshTab(deps: IndicatorDeps, tabId: number): Promise<void> {
  let url = await deps.tabUrl(tabId);
  for (let tries = 0; url !== null && tries < 10; tries++) {
    const key = normalizeUrl(url);
    const saved = key !== null && (await deps.library.getPage(key)) !== undefined;
    await deps.show(tabId, saved);
    const current = await deps.tabUrl(tabId);
    if (current === url) return;
    url = current;
  }
}
