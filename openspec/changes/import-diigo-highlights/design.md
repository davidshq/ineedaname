# Design

## Context

See proposal.md for motivation. The current design is in `openspec/changes/archive/2026-12-24-mvp-local-library`.

- The CSV export at hand is from March 2024. It has 239,489 highlights and 298 sticky notes. All of its pages are already in the library, and 1,302 pages were saved after it. It has no dates, colors, positions, or ids for highlights.
- Diigo's API was used for the whole library on 2026-12-24: 54,618 bookmarks with 243,091 highlights and 292 comments, all of them dated. It has no colors, positions, or ids for highlights.
- The API has everything in the CSV except for files stored on Diigo, which it leaves out: 79 PDFs and 2 images, with 2,495 highlights and 12 sticky notes. It also has 5,591 highlights on the pages saved after the CSV and 506 more on older pages.
- 547 requests, 7 seconds apart, met no limit. Diigo says that there is one, answered with error 400, but publishes no number. Its bot check refuses Node's own client and lets curl through.
- At least 2 of the 79 PDFs are missing from Diigo's own storage. The files are not part of this change.
- All extension pages share one process and one thread.

Measured in Chromium on the development computer with 57,048 pages and made-up highlights shaped like the real ones:

| | 13,513 highlights | 253,002, as built | 253,002, trial of this design |
| --- | --- | --- | --- |
| Open the library | 0.7 s | 3.2 to 3.5 s | 1.0 to 1.2 s |
| Slowest search | 11 ms | 44 ms | 75 ms |
| Library page memory, after cleanup | 105 MB | 624 MB | 183 MB |
| Backup: peak memory | 1.0 GB | 4.1 GB | 0.35 GB, with checksums by piece |
| Backup: longest pause on an open page | not measured | not measured | 10 ms |
| Restore, with the safety backup | 6 s | 30 s | not tried |
| Backup file | 4 MB | 46 MB | 46 MB |

The opening times were repeated on a real disk with the file cache cleared, and held.

## Goals / Non-Goals

**Goals:**
- The highlights are safely out of Diigo before anything is built that depends on them.
- The library is fast at the new size before the highlights go into it.

**Non-Goals:**
- An importer for other Diigo users. That can come with the first one.
- Making rare operations fast. Restoring in 30 s and deleting a collection in 11.5 s are accepted.

## Decisions

**Get the data first.** Diigo is the only part of this that we do not control. A short trial on a few bookmarks shows whether the API works and what it returns. The script then saves every response as it came, before converting anything, so that a mistake in the conversion never needs a second download.

**A script converts either source into one file.** The extension then has one format to read, whichever source is used, and needs no CSV parser. The script is TypeScript in `extension/tools/`, so that it shares the code for page addresses and is tested with the rest. The alternative, reading the CSV in the extension, was planned before the API was considered; it would tie the extension to the poorer source.

**The script reads the Diigo user name, password, and API key from `.env`,** in the root of the repo, which git ignores. It never takes them as arguments, prints them, or writes them anywhere. The file is outside `extension/`, where the build tool would load it. Requests are made one at a time, with a pause between them, and a stopped download continues where it left off.

**The API's answers are the source, and the CSV fills in the 81 stored files.** Their highlights have no dates. The answers have 4 addresses twice and 680 exact repeats of a highlight on one page.

**The file is `library.json` with a named source.** The Memex layout already holds pages, highlights, notes, dates, and markup. A new format name, `ineedaname-import`, adds a `source`, and that source replaces the fixed `memex` in highlight ids. Old Memex files are read as before.

**Highlight ids come from the content.** The script makes each id from a SHA-256 of the page key and the highlight's text as Diigo gave it, with runs of spaces made one. A later download then adds only what is new. Exact repeats on one page become one highlight, and the script reports how many.

**In the CSV, a highlight starts at a line beginning `Highlight:`, and a note at `Sticky notes:`.** The file has no other structure. A sticky note belongs to the highlight before it, as all 298 do. A highlight that itself contains such a line is split in two, without losing text. Dates are UTC and tags are separated by commas; both were checked against the bookmark file. This is used only for the stored files.

**What the source lacks is left empty.** An undated highlight does not take its bookmark's date. Each highlight's place in the file is kept in `original`, and the details pane falls back on it, because ids would otherwise give a random order.

**Imports leave out addresses that have a deletion record.** Deleting a page leaves such a record, and so does changing its address. One rule therefore covers both, for every kind of file. The preview lists what was left out. New highlights for a moved page are left out too. Recording where a page moved would avoid that, and can wait until sync needs it.

**One row of search text for each page.** A new table, `searchText`, holds the page key, the number of highlights, their text in lowercase, and their collections. The library page loads pages and these rows. The details pane, and list rows whose match is in a highlight, read highlights when shown, which takes 0.1 ms for a page. Two alternatives were measured: smaller highlight records still took 1.7 to 3.4 s to load, and searching from disk took 0.65 to 0.85 s for each search. A search index for any part of a word would be large and complicated, and scanning is well inside the limit.

**`searchText` is written in one place.** Every change to highlights goes through one store function that updates the row in the same transaction. It is not in backups; restoring and the database upgrade build it. A test compares it with the highlights after every kind of change, because a wrong row would hide a page from search without a sign.

**Export and the restore question stop loading highlights.** One needs only pages, the other only counts.

**Backups are built in a worker, in batches.** The hidden page starts a dedicated worker that reads 5,000 records at a time. The batches are separate transactions, so if the change counter differs at the end, the backup starts again once and then fails with a message.

**The backup format stays the same.** The browser can only compute a SHA-256 of data held in one piece. Doing that in the worker should need about 1 GB, which has not been measured. If it needs more than 1.5 GB, use a checksum for each piece, as in the trial, and raise the format version.

**Restoring accepts any stamp.** The clock code refuses stamps more than a year ahead, which protects a sync from one bad device. A user's own backup is not a stranger's data, so restoring sets the clock to the latest stamp in the file. This is done in the store; the shared clock file is unchanged.

**Browser tests build with their own mode,** which gives them their own output folder.

## Risks / Trade-offs

- [`searchText` gets out of step] -> One writer, one transaction, and the test above.
- [An import leaves out a page the user wants back] -> The preview lists it, and it can be saved again by hand.
- [The database upgrade runs on the only live library] -> Back up first. The upgrade is one transaction and only adds a table.
- [14 automatic backups of about 46 MB take about 650 MB] -> Accepted, and stated in the README.

## Migration Plan

1. Keep the raw files from Diigo. The download is done.
2. Back up, install the faster build in the everyday profile, back up again, and compare the two files.
3. Restore that backup into a separate profile, import the highlights there, and compare the counts.
4. Import in the everyday profile, and make and check another backup.

To undo the import, restore the backup from step 2. An older build cannot be relied on to open the upgraded database, so to go back to one, restore a backup into it.
