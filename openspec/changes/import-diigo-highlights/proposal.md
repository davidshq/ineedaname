# Proposal

## Why

The user's Diigo highlights, about 245,600 on 36,800 pages, exist only on Diigo, a hosted service in maintenance mode. The bookmark file that was imported does not hold them. Bringing them in makes the library about 19 times larger in highlights, and at that size the extension opens slowly, freezes during its daily backup, and uses too much memory.

## What Changes

- Get the highlights out of Diigo with a script that the user runs, from Diigo's API, with its CSV export for the files stored on Diigo that the API leaves out, into one file that the extension can import.
- Import that file: highlights and their comments attach to the pages already saved, and importing a newer file adds only what is new. Pages marked as read later in Diigo go to the inbox, as the one exception to imports skipping it.
- Any import leaves out pages that the user deleted, or moved to another address, and lists them. Until now an import brought them back.
- The library page no longer loads every highlight. It loads the text to search, and reads highlights when it shows them.
- Backups are built in the background, so that open pages keep working.
- Fix: a backup made after the computer's clock was more than a year ahead can be restored. Until now it passed every check and then failed.
- Browser tests build into a folder of their own, not the one an everyday browser may be running the extension from.

Out of scope: reading Diigo's CSV or calling its API inside the extension, a record of where a moved page went, faster deletion of collections, less memory while restoring, repairing the search text automatically, and anything for PDFs, sync, or drawing highlights on pages.

This change modifies the specs of `mvp-local-library`, which is archived in `openspec/changes/archive/2026-12-24-mvp-local-library`.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `library-import`: accepts the Diigo highlights file, puts pages marked as read later in the inbox, and leaves out pages that the user deleted or moved.
- `library-browsing`: stays fast with 250,000 highlights and while a backup is made, and lists undated highlights in their original order.
- `library-backup`: does not freeze open pages, and restores backups whatever the computer's clock said when they were made.

## Impact

- `extension/src/store`, `src/library`, `src/import`, `src/backup`, the library and offscreen pages, and the test setup. Database version 3 adds a table. Backup files keep their format.
- A new script in `extension/tools/`. It is not part of the extension.
- No new permissions, and the extension still makes no network requests. The script contacts Diigo only when the user runs it.
- Files downloaded from Diigo are private and stay in the git-ignored `imports/` folder.
