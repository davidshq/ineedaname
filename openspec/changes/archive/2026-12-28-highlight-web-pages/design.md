# Design

## Context

See proposal.md for motivation. What shapes the approach:

- The extension has no code on web pages yet. The popup, library, and settings pages open the database themselves. A content script cannot: IndexedDB there belongs to the site.
- `annotations` already has `quote`, `color`, and `selector`. Diigo highlights have `selector: null`. The 13,513 from Memex have selectors in Memex's own layout.
- The library has about 258,000 highlights, at most 545 on a page. The longest is 65,535 characters.
- `announceChange` reaches the worker and extension pages, but not content scripts.
- Every deletion of a highlight so far was the deletion of its page.

The trial of 2026-12-27, on 20 public pages with 194 Diigo highlights:

| | Highlights |
| --- | --- |
| Same text, ignoring spaces and the style of quotes and dashes | 131 (115 without ignoring them) |
| Similar text, scoring 0.8 or more; all right when checked by hand | 10 |
| Not found, on four pages that no longer show the old text | 49 |
| Not found, on other pages | 4 |

A score is 1 minus the share of characters that differ. In 2,812 searches for text from other pages, the best wrong score was 0.62. One right but heavily reworded passage scored 0.64. Everything found was there within 2 seconds. The trial also searched hidden text, and did not draw anything.

Tried in task 1.1 with a small extension on a made-up page, in Chromium 156, with and without a strict content security policy. The oldest supported version, 120, was not available to test.

- Highlights are drawn from a content script, and a click on one can be recognized.
- The page's scripts can read which text is highlighted. They cannot reach a closed shadow root, and do not find its text in the page.
- Text hidden with `display`, `visibility`, `content-visibility`, or a closed `details` is recognized as hidden. Text that is cut off with `clip` is not, and counts as visible.

## Goals / Non-Goals

**Goals:**
- A wrong highlight is worse than a missing one.
- The code that finds text has no DOM in it, so that unit tests cover it.

**Non-Goals:**
- Finding passages that were rewritten. They are listed as missing.
- Following a page that keeps replacing its text for as long as it is open.

## Decisions

**A content script declared for all `http` and `https` pages, in the top frame.** Highlights must appear without a click, so `activeTab` is not enough. An optional permission would make the main feature start switched off. The cost is Chrome's broadest warning, which the README explains.

**On a blocked site the script stops after one question to the worker.** It asks before it reads any text, and then only listens for the site being turned on. The alternative is to register the script while running, with blocked sites excluded, so that none of our code runs there. That is a stronger promise, but it needs the `scripting` permission and a second copy of the list that must be kept in step, also after a restore.

**The worker owns every read and write for the page.** The script sends messages, and the worker answers with only what the panel and the search need: the id, text, note, dates, and position of each highlight of that page.

**The worker does not trust the script.** It checks the shape of each message, accepts from a tab only the message types meant for pages, and takes the page's address and title from the browser's record of the tab. The script also sends the address at which the text was selected. If its page key differs from the tab's, the highlight is refused, as the site has moved on.

**One store function saves the page and the highlight, in one transaction.** `addHighlight` creates the page if it is not there. It looks inside the transaction, so that saving from the popup at the same moment cannot cause a second save or a lost highlight. Making the same highlight twice returns the first one.

**The blocked sites are a new setting, `blockedSites`, a list of host names without `www.`.** Settings are already in backups. `isSettings` accepts a file without the list, and the default, an empty list, fills it in. Older versions ignore it, so the backup format keeps its number. Blocking and unblocking are store functions of their own, which change the stored list and do not replace it with one read earlier. The list starts empty: any list of banks and mail sites would be incomplete.

**Finding text works on a squeezed copy of the page.** The script walks the visible text nodes and builds one string without spaces and invisible characters, with one style of quotes and dashes, and a map from each character back to its node and offset. Stored text is squeezed in the same way. Paragraph breaks then make no difference, which matters because Diigo's text has lost them.

The order, for each highlight:

1. All places with the same text. If there is one, that is it.
2. If there are several, the ones whose surroundings match the stored 32 characters on most sides. If several remain, the one nearest the stored position. Without stored surroundings, only whole words count, because "art" without spaces is also in "start", and several are a tie, for which nothing is drawn. With them, text under 20 characters counts only where at least one side still matches. A side with nothing stored matches at that edge of the page. A short highlight whose surroundings both changed is therefore missing, which is better than one drawn inside another word.
3. If there is none and the text has at least 20 characters, `approx-string-match` with at most a fifth of the characters different. Several equally good places are settled as in step 2. If surroundings were stored, it only looks between them, where both are still as they were.

The last rule came from the tests. When an entry in a list is gone, its neighbors still have the right text on one side, and an edited entry can be less like itself than like its neighbor. The cost is that a passage is missing when it and the text next to it have both changed.

The library was chosen after reading the Hypothesis client, which uses it but has no minimum score. Text over 5,000 characters is only looked for as it is, because the time for an approximate search grows with its length.

**Hidden text is skipped.** Pages hold copies of their text for menus and other screen sizes. In the trial, 5 to 7% of random passages were still tied with 32 characters on each side, probably for this reason. The effect of skipping on real pages has not been measured, so task 5.1 does that.

**It looks for the same text at once and after changes to the page, for 15 seconds, and for similar text when the page has been quiet for a second, and at the end.** Only then is a highlight missing. Until then it is "being looked for". Opening the panel looks again, which covers text that was opened later. Work is done in pieces of about 40 ms. With 100,000 characters and 500 highlights, half of them missing, the longest pause was 75 ms, and 398 ms when the work was not split up. The others were drawn within 0.1 s. Each round belongs to one address and one list of highlights, and its result is dropped if either has changed.

**Positions are stored as W3C selectors:** a `TextQuoteSelector` with the text and 32 characters on each side, and a `TextPositionSelector` that counts in the squeezed text. The position only decides between equal places, so a later change to the squeezing does no harm. Selectors in another layout, such as Memex's, are left alone and treated as absent; those highlights are found by their text.

**A highlight with `selector: null` gets one when it is found as the same text in one place.** This was decided on 2026-12-26. It means that visiting a page can change the library, and so make a daily backup due. `updatedAt` does not change, and nothing is announced, because nothing that is shown changes.

**Highlights are drawn with the CSS Custom Highlight API.** It does not touch the page's elements, so it cannot break sites that manage their own. All are drawn in one color for now, with a text color that keeps the contrast. The alternative, wrapping text in elements as Hypothesis does, was rejected for that reason. A click is matched to a highlight by the position in the text under the pointer. Clicks on links, and clicks that end a selection, are left alone.

**The bar and the panel live in a closed shadow root and react only to real user events.** The page's styles then cannot reach them, and its scripts can neither press the buttons nor read the notes. The alternative, a frame with an extension page in it, separates them more strictly, but it lets any site detect the extension. All text is set with `textContent`.

**The list is in a collapsible panel on the page,** as the requirements have it and as in Diigo. It starts collapsed at the right edge and lies over the page, so that the layout stays as it is. While collapsed it shows the number of missing highlights, which is how the user notices them. It appears only on pages with highlights. The tools that it will also hold come with later changes. It is not there where the script does not run, such as on PDFs and blocked sites; those highlights are in the library.

**The shortcuts use Chrome's own `commands`, with Alt+H suggested to highlight and Alt+Shift+H to open the panel.** This needs no permission or code on the page, and the user can change them in Chrome. They are also the way to do both without a mouse, as anything we add to a page is hard to reach with Tab.

**Removing asks first, and there is no undo,** which is in the someday list. This is how the library page already deletes. A removed highlight leaves a deletion record, as one deleted with its page does.

**A highlight removed on its own is marked as such in its deletion record,** in `original`, which backups already accept. The import needs to tell the two apart: it must leave out one that the user removed, but add those of a page that was deleted and saved again. Comparing the dates of the page and the deletion was rejected, because moving a page renews its dates. Deleting the page clears the mark.

**The worker passes changes on to tabs.** On `library-changed`, it tells the scripts in the tabs concerned, which ask for their highlights again. A message from the worker does not reach the worker itself, so after its own writes it updates the icons directly and tells open extension pages.

## Risks / Trade-offs

- [Our code runs on every page, and a fault in it could disturb any site] -> No changes to the page's elements except one host element for the bar and the panel, a time limit on the work, and an off switch for each site.
- [A site's own scripts can probably read which text is highlighted, through the same browser API] -> Accepted for the text, which is the page's own. Notes are only in the closed shadow root, and tags never reach the page. Task 1.1 checks this, and the README says so.
- [Custom highlights may not work from a content script as assumed] -> Task 1.1 tries this before anything else. If it fails, stop and revise this design.
- [Two nearly identical passages on one page, such as entries in a list] -> Not for highlights made here, whose surroundings are stored; the unit tests cover it. An imported highlight that has never been found has only its text, so if that is gone, it can still be drawn at a neighbor that is nearly the same.
- [The trial was small, and one page had 43 of the 194 highlights] -> Task 5.1 repeats it with the finished build.
- [Sites that redraw their text after 15 seconds lose their drawn highlights] -> They return when the panel is opened or the page reloaded.
- [Tabs that were open before an update have no working script] -> They need a reload, as the README says.

## Trial on Real Pages

Run 2026-12-28 with the production build and a restored copy of the full library, on 17 live public pages, one per site, with 170 imported highlights. At the user's request the agent did the checking: every drawn text was compared with the stored one, the missing ones were searched for separately, and some pages were looked at in screenshots.

| Highlights | Number |
| --- | --- |
| Drawn, same text | 91 |
| Drawn, changed text | 20 |
| On the page more than once, not drawn | 5 |
| Missing | 54 |

- **None was drawn on a wrong passage.** Of the 20 on changed text, a few start or end some characters off, and so take in a bit of the text beside them.
- **One of the 54 was called missing though its words are there.** Its stored text has 19 characters and ends in a "#" that the page no longer shows, and text that short must be the same.
- **Whether text is there more than once can depend on the width of the window.** Four headings were drawn at 1280 pixels and not at 1400, where the page also shows a table of contents.
- **Of 36 pages tried, 8 did not load, and 11 now lead to another address,** some to the same article and some to something else. The highlights saved under the old address are not shown there, and nothing says so. These pages are not in the table.
- **The shortcut worked** with key events sent to a browser window on a virtual screen, not with a physical keyboard. The new highlight was drawn again after a reload, and was removed by clicking it.

## Migration Plan

Nothing in the database changes shape. Back up, build, and reload the extension, as for any update. Going back to the version before is possible: it keeps the new setting and the selectors without using them. It would import removed highlights again.
