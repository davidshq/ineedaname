# Proposal

## Why

The library is stranded in tools that are failing: Memex 1 no longer syncs or backs up, and Diigo is a hosted service whose seems in maintenance mode. This change gets a usable replacement live quickly: save pages, find them again, bring the old data in, and get a dependable backup file that can go to cloud storage until a sync server exists.

## What Changes

- New Chrome (Manifest V3) extension that keeps the whole library in the browser. No account, server, or network access.
- Save the current page from a popup with title, URL, description, tags, collections, and a private flag. "Save and close tab" does it in one step.
- Toolbar icon shows whether the current page is already saved.
- Library page to browse, search, filter, edit, and delete items, with an inbox and Mark as read.
- Import Diigo and browser bookmark files, and the Memex 1 library already extracted, including its highlights and notes. Imported highlights can be read and searched; they are not yet drawn on pages.
- Keep the Memex details that the first import left out: nested collections, authors, publication name and date, accessed date, preview image links, collections on single highlights, and the date a page was added to a collection. Importing the corrected file adds them to pages already in the library.
- The import preview names everything in the file that will not be imported.
- Back up the whole library to one compressed file, automatically each day and on demand. Restore from that file. Export bookmarks in the standard HTML format for use elsewhere.

Out of scope: creating highlights or notes on pages, the annotation panel, PDFs, images, region capture, context menus, search-engine results, sync, sharing, uploading to a cloud provider directly, backup encryption, importing Memex's cached page text, and moving items to Seen. Also out of scope: showing preview images (only their links are kept), editing the publication details, choosing collections for a highlight by hand, and Memex's empty collections, sharing links, privacy levels, site icons, templates, and settings.

## Capabilities

### New Capabilities
- `url-matching`: reducing a page address to a stable identity so the same page is recognized each time.
- `page-saving`: saving, editing, and removing the current page, and its place in the inbox.
- `saved-indicator`: showing on the toolbar icon whether a tab's page is saved.
- `library-browsing`: listing, searching, filtering, editing, and deleting saved items, and managing collections.
- `library-import`: bringing in Diigo, browser, and Memex 1 data without duplicates or silent loss.
- `library-backup`: complete backup files, restore, and portable export.

### Modified Capabilities

None. The project has no existing specs.

## Impact

- New code only: an extension project in `extension/`.
- Reuses URL matching and clock code copied from the Seen extension in the `know-everything` project. That project is not changed.
- Permissions: `tabs`, `unlimitedStorage`, `alarms`, `downloads`, `offscreen`. No access to page content and no host permissions.
- Private test data stays in the git-ignored `imports/` folder and must not appear in committed tests, fixtures, or logs.
