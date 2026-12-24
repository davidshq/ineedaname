import type { PageRecord } from '../store/types';

const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escape = (s: string) => s.replace(/[&<>"']/g, (c) => ESCAPES[c] ?? c);

/** The library as a standard bookmark file, which browsers and bookmark tools import. No highlights. */
export function toBookmarksHtml(pages: readonly PageRecord[]): string {
  const lines = pages.map((p) => {
    const attrs = [`HREF="${escape(p.url)}"`];
    if (p.savedAt !== null) attrs.push(`ADD_DATE="${Math.floor(p.savedAt / 1000)}"`);
    attrs.push(`PRIVATE="${p.private ? 1 : 0}"`);
    // Commas separate tags in this format, so one inside a tag cannot be kept.
    if (p.tags.length) attrs.push(`TAGS="${escape(p.tags.map((t) => t.replaceAll(',', ' ')).join(','))}"`);
    const description = p.description ? `\n    <DD>${escape(p.description)}` : '';
    return `    <DT><A ${attrs.join(' ')}>${escape(p.title || p.url)}</A>${description}`;
  });
  return `<!DOCTYPE NETSCAPE-Bookmark-file-1>
<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">
<TITLE>Bookmarks</TITLE>
<H1>Bookmarks</H1>
<DL><p>
${lines.join('\n')}
</DL><p>
`;
}
