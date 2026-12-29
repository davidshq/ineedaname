# Design

## Context

See proposal.md for the reasons. A page's identity is its normalized address, the content script asks the worker for the highlights of the tab's address, and the worker trusts only what the browser says that address is. After a redirect, that is the new address, and nothing in the page names the old one.

### How often it happens

Measured 2026-12-28 with a plain headless browser on 90 public pages from the library with highlights, one per site, up to 12 highlights each. Addresses with a query were left out. The highlights were looked for with the extension's text rules, but without its final 15 seconds.

| Result | Pages |
| --- | --- |
| Loaded at the saved address, highlights found | 36 (28 all, 8 some) |
| Loaded at the saved address, none found | 9 |
| Moved within the site | 14 (8 all found, 4 some, 2 none) |
| Moved to another site | 2 (none found) |
| 404 | 6 |
| Other errors: 403, 429, 503, 520 | 20 |
| No answer | 3 |

- All 16 moves were made by the server, none by a script on the page.
- At none of the 16 did the page's `canonical` link name the saved address.
- Many of the 403 answers are probably meant for automated browsers. A 403 therefore says little about whether a page still exists.

### Trial with the finished build

The same 90 pages, opened 2026-12-28 with the extension and a restored copy of the library in a separate profile, for 19 seconds each.

| Result | Message | Pages |
| --- | --- | --- |
| Saved address, highlights found | None | 36 |
| Saved address, none found | None of its highlights are on this page | 9 |
| Moved, highlights found | Offer to use the new address | 10 |
| Moved, none found | The address you saved now leads here | 2 |
| Moved to a page that is saved too | None, it shows its own highlights | 2 |
| Moved, then moved again by a script | None | 2 |
| 404 | Gone | 6 |
| Other errors | The site did not show this page | 20 |
| No answer | - | 3 |

- No update was offered without a drawn highlight. The ten offers had 1 of 9, 12 of 36, and otherwise at least 3 of 4 highlights. The one with 1 of 9 matched a passage of 19 words in the main text, at a similar address of the same site.
- No request went to the archive.
- The first run called 7 pages that answered 403 replaced. They check for robots, and change their address while they load and then put it back, which lost the status. It is now kept for the address that Chrome's own record of the load names.
- On a real archived copy of example.com, a highlight made on the page itself was drawn.

### What Chrome tells an extension

Tried in Chromium 156 with a small test extension.

- A content script can read the status of its page from `performance.getEntriesByType('navigation')`, without a permission. 403, 404, 410 and 500 were all right.
- `tabs` reveals the address before a redirect only for tabs opened with Ctrl or the middle button. **On a plain click on a link in the library page it does not.**
- `webNavigation` reveals it in every case tried, also in the same tab, and marks the arrival as `server_redirect`. According to Chrome's documentation its warning is "Read your browsing history", the same as that of `tabs`.
- Our Dexie version opens a database that a newer version has changed, so going back to the version before stays possible.

### How others do it

| | Page moved | Text gone from the page | Page gone |
| --- | --- | --- | --- |
| **Diigo** | Nothing found in its help or our inventory | Lists the highlights that "the current page no longer contains" | A cached copy, a paid feature, made when the page is saved |
| **Memex 1** (2020 source of a fork) | Reads the `canonical` link with the page's details. No use of it for finding highlights turned up | An error in the browser's log only | Nothing found |
| **Memex 2** (source of 2026-12-28) | Nothing found | No message found | Holds saved content on its server |
| **Hypothesis** | Treats pages with the same `canonical` link or DOI as one. Otherwise its help says to search by site and to tell the publisher | A separate "Unanchored" list | Nothing found in its help |

"Nothing found" means that a search of the source or help did not turn it up, not that it is certain to be missing. No tool was run for this.

Two lessons. Hypothesis cannot undo a wrong `canonical` match, and a site that gives every chapter the same link has them all merged. And a [study of its annotations](https://arxiv.org/abs/1512.06195) found 22% no longer attached to their page, of which public web archives could bring back only about 12%. The archive is worth a link, but it is not a safety net.

### Viewpoints considered

Written by the agent, arguing from each of these positions in turn. They are not statements by real people.

- **Annotation research:** the highlighted text is the best evidence that two addresses hold the same page, better than anything the site declares. -> Offer an update only where text was found.
- **Data integrity:** a wrong merge is worse than a missed one, and an address changed silently cannot be noticed. -> Always ask, and never act on an absence.
- **Digital preservation:** 404 is the only case that people call link rot, but replaced pages were more common in the sample. Only a copy made while the page is there protects it. -> Cover all three cases, and see the last decision below.
- **Privacy:** the address of a saved page can itself be private. Asking an archive about it automatically would reveal it. -> A link, a sentence that says what it sends, and no request before the click.
- **Interaction design:** one sentence for the page is better than 28 entries that each say "missing", and a message that appears on every sign-in page will be ignored. -> One message above the list, and silence on pages that many addresses lead to.
- **Browser engineering:** status codes are free, redirects are not, and 403 mostly means "not you". -> Only 404 and 410 count as gone.
- **Pragmatic engineering:** no crawler, no merging, no filter until someone needs them. -> See the non-goals.

They disagreed on two points: whether to draw highlights at a new address before the user confirms it, and whether to store copies of pages now. Both are settled below.

## Goals / Non-Goals

**Goals:**
- Never show a saved page's highlights as simply absent without a reason.
- Do it from what the user's own visit reveals.

**Non-Goals:**
- Guessing from words such as "not found" in the text. The status and the missing highlights are enough.
- Using the `canonical` link. It would have helped in none of the 16 cases.
- Telling a moved page on the toolbar icon. It stays "not saved" at the new address until the user updates it.

## Decisions

**The worker notes where a saved address leads, with `webNavigation`.** When a navigation in a tab's main frame starts at a saved address, it stores that address for the tab. When the page arrives as `server_redirect` under another key, it knows both. The browser can stop the worker in between, so the note is a row in the `meta` table. If the site redirected it, the note then says where the tab arrived, until the tab opens another page or is closed. Otherwise it is removed on arrival. A tab that takes more than a minute to arrive is not followed. Events of one tab are handled in order. *Alternative:* open pages from the library with our own code, which needs no permission. It would miss old links on other pages, bookmarks and typed addresses, and it would replace ordinary links by scripted ones. *Alternative:* `webRequest`, which shows the same but sees every request.

**What a visit found is one record per saved page, in a new table `visits`:** its key, the date, the state (gone, refused, moved, or none found), the status, the address it leads to with its key, how many highlights were found, and whether the user said that it is another page. It is written only when something is wrong and removed when a visit finds the page in order. A visit that fails or finds nothing keeps where the address led before, and the user's answer about it. Ordinary visits cost no write. An index on the new key answers "does a saved page lead here?". Writing it does not count as a change to the library, so it causes no backups. A restore clears it. Deleting a page or changing its address removes its record in the same transaction.

**The worker decides which saved page a tab stands for,** in one function that highlighting, removing, and the panel all use:

1. the page saved under the tab's address;
2. for an address of the Internet Archive, the page saved under the address inside it;
3. the saved page that this tab was just redirected from;
4. a saved page whose record leads here, with at least one highlight found, the latest if there are several.

A page that the user called another one is left out of 3 and 4. New highlights go to the saved page in cases 1 and 2, and in 3 and 4 only if highlights were found. Otherwise the tab is an unsaved page like any other.

**Highlights are drawn at the new address before the user confirms.** The rules for a match are as strict as at the old one, and seeing them is how the user can tell that it is the same page. *Alternative:* ask first, with nothing to go by. Positions are not stored there until the address has been updated.

**The offer appears only where a highlight was found.** Without any, the page may be a sign-in or home page, and one click would attach the record to it. The popup offers the update for a saved page without highlights, as there the user has asked, and it shows both addresses.

**Updating uses the existing `editPage`.** It moves the highlights, refuses an address that is taken, and leaves a deletion record for the old address, by which a later import knows not to add the page again. The user can take it back by editing the address.

**The content script reports the status and the result of its final look.** Both come from its own world, which the site's scripts cannot reach. The worker checks the message as it does the others, and accepts counts only up to the number of highlights that the page has.

**The archive link is `https://web.archive.org/web/<date>/<address>`,** with the day the page was saved. The archive itself goes to the closest copy: a request for 1 June 2015 ended at one from 2 June. The page's text is in the top frame, so the existing content script works there. The address passes through the helper that allows only `http` and `https`. *Alternative:* ask its availability service first, which would send addresses without a click.

**Copies of pages stay in someday, but should be planned next.** They are the only real protection for pages saved from now on, and the preservation view wanted them here. They need decisions of their own about size, backups, and rendering untrusted HTML, and they cannot help the pages that are already gone.

## Risks / Trade-offs

- [A new permission] -> No new warning, and it is used only to compare addresses with the library. A change of plan costs little: only the first decision depends on it.
- [A saved address leads to a page that happens to hold one short highlight] -> It is drawn, and the update offered, but not made. The panel shows both addresses and the count.
- [After an update, a newer Diigo file still has the old address] -> The import lists the page as left out, as it does today for an edited address, so highlights added in Diigo since then are not imported.
- [Some sites send the real page with the status 404] -> The panel calls it gone, though its highlights are drawn. Not seen in the trial, and looking at the highlights first would let one short match hide that a page is gone.
- [The table records visits] -> Only the last problem of a saved page, never other pages, never for blocked sites, and it stays in the browser.
- [The archive rarely has the text] -> The link says "Look for a copy", not that there is one.
- [Moves made by a script are not noticed] -> None in the first sample, but 2 of 16 in the trial went on by script after a redirect. The user sees an ordinary unsaved page, as today.
- [The sample is small and comes from an automated browser] -> The last task repeats it with the finished build.

## Migration Plan

Version 4 of the database only adds an empty table. Going back works, as tried above, and leaves the table unused. Chrome should not ask the user to accept the new permission, as its warning is already there. The first task checks this with an update of an installed copy.
