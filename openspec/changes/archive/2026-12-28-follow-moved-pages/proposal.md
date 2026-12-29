# Proposal

## Why

Saved pages move, disappear, and get replaced, and then their highlights vanish without a word. In a sample of 90 public pages from the library, one per site, 61 loaded. 16 of those now lead to another address, where the extension shows nothing, although 12 of the 16 still hold highlighted text. 6 were gone (404), and 9 loaded at the saved address but held none of their highlights.

## What Changes

- **Moved pages:** when a saved address leads to another one, the highlights are looked for and drawn there. The panel says that the page was saved under another address, and how many highlights were found. If any were, it offers **Use this address** and **Not the same page**. The saved address never changes without the user's say.
- **Gone or refused pages:** the panel says that the page is gone (404 or 410), or that the site did not show it (other errors, which may be temporary), and still lists the highlights with their notes.
- **Replaced pages:** when a page loads but holds none of its highlights, the panel says so in one sentence, instead of only marking each one as missing.
- **Internet Archive:** in these cases, and for every saved page in the popup and the library, a link opens the archived copy closest to the day the page was saved. Highlights are drawn on that copy too. Nothing is sent to the archive until the user opens the link.
- **Popup:** on a page that was saved under another address, it says so and offers to update the address, instead of only offering to save the page a second time.
- **Library:** a page's details say what the last visit found, if that was a problem.
- **New permission `webNavigation`,** the only way found to learn which address a redirect came from, for every way of opening a page. Chrome shows no new warning, as `tabs` already has the same one.

Out of scope: storing copies of pages, checking pages that the user does not visit, a library filter for problem pages, merging two saved pages, moves made by a script on the page, and pages whose site no longer exists, beyond the archive link in the popup and the library.

## Capabilities

### New Capabilities

- `page-availability`: what the user is told and can do when a saved page has moved, is gone, or no longer holds its highlights.

### Modified Capabilities

- `page-highlighting`: a highlight made on a page whose highlights are shown from another saved address, or on an archived copy, belongs to the page that is already saved.

## Impact

- The background worker, the messages between it and the pages, the content script and its panel, the popup, the library's details pane, and the store.
- One new table in the database, which goes to version 4. It holds what recent visits found. It is not backed up, as visiting the page finds it again. The backup format does not change.
- One new entry in `permissions`: `webNavigation`.
- No new dependency, and still no network requests by the extension.
