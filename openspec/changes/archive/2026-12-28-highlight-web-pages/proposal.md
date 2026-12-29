# Proposal

## Why

The library holds about 258,000 highlights, but none of them can be seen on the page they came from, and new ones can only be made in the tools that the user wants to leave. A trial on 20 real pages found 141 of 194 highlights again, and never in the wrong place, so drawing them is feasible.

## What Changes

- Selecting text on a web page offers **Highlight**. A keyboard shortcut does the same.
- Highlighting on a page that is not saved saves it first, to the inbox.
- Highlights, imported ones included, are drawn again when the user returns to the page.
- A collapsible panel on the page lists its highlights with their notes. It says which are missing from the page, which are on text that has changed, and which fit in more than one place. From there the user can jump to one or remove it. While collapsed, it shows how many are missing.
- Importing a file again leaves out highlights that the user removed.
- The user can turn all of this off for a site, from the popup or the settings page.
- The extension now runs on every web page. **Chrome will describe this as reading and changing data on all websites.**

Out of scope, for later changes: notes, choosing colors, the continuous highlighter and the other tools that the panel will hold, menus, configurable shortcuts, PDFs, regions, text inside frames, and removing highlights in the library page.

## Capabilities

### New Capabilities

- `page-highlighting`: making highlights on web pages, drawing them again on later visits, and accounting for those that cannot be placed.
- `site-blocking`: turning the extension's features on pages off for chosen sites.

### Modified Capabilities

- `library-import`: importing a file again does not bring back highlights that the user removed.
- `library-backup`: backups made before blocked sites existed can still be restored.

## Impact

- A new content script on all `http` and `https` pages, new code in `extension/src/highlight`, and changes to the background worker, the store, the popup, the settings page, the import, and the check of backup files.
- One new dependency in the extension: `approx-string-match` (MIT, no dependencies of its own).
- No new entry in `permissions`. The access to all sites comes from the content script.
- The database and the backup format keep their versions. The extension still makes no network requests.
