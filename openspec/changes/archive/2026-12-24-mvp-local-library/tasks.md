# Tasks

## 1. Project setup

- [x] 1.1 Create the WXT TypeScript project in `extension/` with popup, library, settings, and background entry points and the permissions in proposal.md, and verify the build loads unpacked in Chrome with no manifest errors
- [x] 1.2 Add the fixed manifest `key`, and verify the extension ID is the same when the build is loaded from two different folders
- [x] 1.3 Set up type checking, lint, and Vitest in `npm test`, and verify that a deliberate type error fails it
- [x] 1.4 Set up Playwright with the extension loaded, and verify a smoke test opens the popup page
- [x] 1.5 Add a generator for made-up libraries of any size, and verify it produces 60,000 pages and 15,000 highlights with no data from `imports/`

## 2. Matching and storage

- [x] 2.1 Copy URL matching and its tests from Seen, noting the source commit, and verify every `url-matching` scenario has a passing test
- [x] 2.2 Copy the clock module and its tests from Seen, noting the source commit, and verify the tests pass
- [x] 2.3 Build the store for pages, annotations, and collections with field stamps, deletion records, and the change counter, and verify with unit tests that an edit stamps only changed fields and a delete leaves a deletion record
- [x] 2.4 Add bulk write in one transaction, and verify with a browser test that a failure partway leaves the previous 60,000-page library intact

## 3. Backup and restore

- [x] 3.1 Build the backup writer and reader, and verify with unit tests that a round trip is identical and that cut short, altered, and newer-version files are refused
- [x] 3.2 Save backups to the fixed folder through the offscreen document and downloads API, and verify in a browser test that the file exists, has the expected size, and updates the last backup time
- [x] 3.3 Build restore with the check, summary, confirmation, and safety backup, and verify in a browser test that a 60,000-page library restores into an empty profile unchanged, and that a failed safety backup stops the restore
- [x] 3.4 Add the daily schedule, catch-up at startup, and 14-file limit, and verify with tests using a fake clock that unchanged libraries are skipped, failures delete nothing, and manual backups are never deleted
- [x] 3.5 Export bookmark HTML, and verify it can be read back by the import parser and by Chrome's own bookmark import

## 4. Saving and the icon

- [x] 4.1 Build the popup for new and saved pages, and verify each `page-saving` scenario with a browser test
- [x] 4.2 Add tag suggestions with keyboard control, and verify they appear within 100 ms with 5,000 tags
- [x] 4.3 Add Save and close tab, and verify the tab stays open when saving fails
- [x] 4.4 Build the icon states and refresh rules, and verify each `saved-indicator` scenario with a browser test, including a restart

## 5. Library

- [x] 5.1 Build the list with inbox, everything, and collection views, drawing only visible rows, and verify the first items show within 2 seconds at 60,000 pages
- [x] 5.2 Add search and filters, and verify the `library-browsing` search and filter scenarios, with results inside 200 ms at full size
- [x] 5.3 Add the details pane with highlights, edit, open, delete, and mark as read, and verify with a browser test
- [x] 5.4 Add collection create, rename, and delete, and verify that deleting a collection keeps its items
- [x] 5.5 Add backup status and the warning, and verify it appears after a failed backup and after 3 days of unsaved changes

## 6. Import

- [x] 6.1 Build the bookmark file parser for Diigo and browser files, and verify with made-up files covering tags, descriptions, dates, private, `no_tag`, folders, and malformed entries
- [x] 6.2 Build the Memex 1 reader, and verify with a made-up file that Spaces, tags, dates, notes, colors, and position data are kept
- [x] 6.3 Build matching, combining, and the preview, and verify that repeating an import changes nothing and the inbox count never changes
- [x] 6.4 Write imports in one transaction with a final summary, and verify that closing the page partway leaves the library unchanged

## 7. Settings and guide

- [x] 7.1 Build the settings page with private by default, automatic backup, Back up now, restore, import, and export, with the notes on unencrypted files and removing the extension, and verify each setting takes effect
- [x] 7.2 Write `extension/README.md` covering install, where backups are saved, and restore, and verify by following it in a new browser profile

## 8. Going live with real data

- [x] 8.1 Import the real Memex and Diigo files into a test profile, and verify 57,048 pages and 13,513 highlights and notes, or explain every difference
- [x] 8.2 Back up that library, restore it into a second profile, and verify that both are identical
- [x] 8.3 Verify that no committed file contains anything from `imports/`
- [x] 8.4 With the user, install in their everyday profile in a Chromium-based browser, import, make a backup, and verify the file is in the backup folder

## 9. Memex details left out of the first import

- [x] 9.1 Add the new page, highlight, and collection fields with their stamps, and the database upgrade to version 2, and verify with a unit test that a version 1 library keeps every value, and with a browser test that 60,000 pages upgrade completely or not at all
- [x] 9.2 Move backups to format version 2 and convert version 1 files on restore, and verify with unit tests that both versions restore and that the round trip of a version 2 file is identical
- [x] 9.3 Add moving a collection to the store, refusing loops, with inner collections moving up when their parent is deleted and highlights losing a deleted collection, and verify with unit tests, including a stored loop and a missing parent
- [x] 9.4 Show nesting in the collection list, include inner collections and highlights in views and counts, and add a keyboard-usable control to move a collection, and verify each nested collection scenario with a browser test and the full-size time limits again
- [x] 9.5 Show authors, publication, published and accessed dates, and highlight collections in the details pane, and search authors and publication, and verify with tests, including that a preview image link causes no request
- [x] 9.6 Read `library.json` version 2 as well as version 1, and combine the new details into existing pages, highlights, and collections, and verify with made-up files each new `library-import` scenario and that a second import changes nothing
- [x] 9.7 List in the preview what the file holds that will not be imported, and verify with a made-up file that has page text and an unknown field
- [x] 9.8 Update `extension/README.md` for nested collections, what is kept from Memex, and what is not, and verify it against the finished build
- [x] 9.9 Correct the extraction script in the user's Memex folder to write a new version 2 file and print what it leaves out, and verify by comparing counts of authors, publication names, dates, preview links, nesting, and highlight collections with the raw tables
- [x] 9.10 Restore the user's current backup into a separate profile, import the corrected file, and verify that the page and highlight counts are unchanged and that every new detail matches the raw tables
- [x] 9.11 With the user, back up, update the extension in their everyday Edge profile, import the corrected file, back up again, and verify the new backup against 9.10
