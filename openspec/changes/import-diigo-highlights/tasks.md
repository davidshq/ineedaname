# Tasks

## 1. Get the highlights out of Diigo

- [x] 1.1 Write a script that reads the user name, API key, and password from a git-ignored `.env` and saves the responses in `imports/`, and verify with made-up responses that it never prints or stores the password or key
- [x] 1.2 With the user, try it on a few bookmarks, and record in design.md whether the API works, what it returns for each highlight and comment, and its limits
- [x] 1.3 Extend the script to download everything, one request at a time, continuing after a stop, and verify with a made-up server that a stopped download ends up complete and without repeats
- [x] 1.4 With the user, download everything, and verify the number of highlights against the CSV, explaining any highlight that is only in the CSV
- [x] 1.5 Convert the saved responses, with the CSV for the files stored on Diigo, into an import file with content-based ids and each highlight's place, and verify with made-up data covering markup, comments, repeats, empty highlights, and one fixed id

## 2. Safety fixes

- [x] 2.1 Give the browser tests their own build mode and folder, update the README, and verify that `npm run e2e` leaves `.output/chrome-mv3` untouched
- [x] 2.2 Accept any stamp when restoring, and verify with a unit test that a backup with stamps two years ahead restores and that later changes count as newer

## 3. Speed at 250,000 highlights

- [x] 3.1 Extend the made-up library generator to the shape of the real highlights, with no text from `imports/`, and verify its totals and share of markup against the figures in design.md
- [x] 3.2 Add the `searchText` table, the one function that writes it, and database version 3, and verify with unit tests that it matches the highlights after each kind of change, and with a browser test that a full-size upgrade completes or changes nothing
- [ ] 3.3 Load the library page from pages and `searchText`, and read highlights when shown, and verify that the existing search, filter, and collection tests pass and that a slow read never puts a highlight on the wrong row
  - Read the pages and `searchText` in one transaction, so that a change between two reads cannot show a page with the wrong highlights
  - In the same change, make Cancel in the edit form show the page's current details. It shows those from when the form was opened, so a page marked as read elsewhere meanwhile still offers Mark as read. Verify with a browser test
- [ ] 3.4 Stop loading highlights for the bookmark export and the restore question, and verify that both still give the same result
- [ ] 3.5 Build backups in a worker, in batches, and verify that versions 1 and 2 still restore, that a full-size round trip is identical, that a page saved during a backup leaves a consistent file, and that peak memory is under 1.5 GB
- [ ] 3.6 Verify the limits in the `library-browsing` and `library-backup` specs with browser tests at 60,000 pages and 250,000 highlights, including a backup due at startup

## 4. Import

- [ ] 4.1 Leave out addresses that have a deletion record, for every kind of file, and list them in the preview and summary, and verify with tests that a deleted page stays deleted and a moved page is not duplicated
- [ ] 4.2 Read the new file format with its source, fill empty notes of known highlights, show highlights with entities but no tags, or with a cut-off tag, as plain text, put pages marked for the inbox there and say how many in the preview, and verify each scenario of "Diigo highlights", "Import a newer file" and "Imports skip the inbox" with made-up files, and that Memex files import as before
- [ ] 4.3 List undated highlights in file order in the details pane, and verify with a browser test
- [ ] 4.4 Update `extension/README.md` for the script, the new file, pages that are left out, and the size of backups, and verify it against the finished build

## 5. Going live

- [ ] 5.1 With the user, back up, install the build in their everyday Edge profile, back up again, and verify that both backups hold the same records
- [ ] 5.2 Restore that backup into a separate profile, import the real file, and verify the counts against the file, that no page lost anything, and the time limits
- [ ] 5.3 With the user, import in the everyday profile, back up, and verify the backup against 5.2
- [ ] 5.4 Verify that no file to be committed has anything from `imports/`, a password, or an API key
