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

The shape of the real highlights, measured on the converted file on 2026-12-26, and what `makeFullLibrary` in `extension/tests/support/generate.ts` makes with made-up words:

| | Real | Made up |
| --- | --- | --- |
| Highlights from Diigo | 244,794 | 250,689 |
| Pages with highlights | 36,764 | 36,764 |
| Highlights on a page: middle, 99 of 100, most | 3, 50, 545 | the same curve |
| With markup | 63.9% | 64% |
| Plain text, in characters | 65.0 million | 66.8 million |
| As Diigo gave it, in characters | 101.8 million | 105.8 million |
| Longest text, longest with markup | 42,572 and 65,535 | the same curve |
| With characters that take two bytes in memory | 29% | 29% |
| Size of the text when compressed | 37% | 34% |

The library will have about 258,300 highlights in all, and the made-up one has 264,189. The limits in the specs, at 250,000, are checked with that one. Nothing was added to Diigo after the download, so it is final. Three highlights are exactly 65,535 characters long, so Diigo probably cut them off.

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

**The API's answers are the source, and the CSV fills in the 81 stored files.** Their highlights have no dates. The answers have 4 addresses twice. Only pages with highlights or a "read later" mark are converted, because the bookmark file has the rest.

**The file is `library.json` with a named source.** The Memex layout already holds pages, highlights, notes, dates, and markup. A new format name, `ineedaname-import`, adds a `source`, and that source replaces the fixed `memex` in highlight ids. Old Memex files are read as before.

**Highlight ids come from the content.** The script makes each id from a SHA-256 of the page key and the highlight's text as Diigo gave it, with runs of spaces made one. A later download then adds only what is new. Exact repeats on one page become one highlight, with the earliest date and every different comment, and the script reports how many. A highlight without text gets its id from its comment, so that separate comments stay apart; one with neither is left out and counted. The way ids are made must never change, or every highlight would be imported again.

**The file differs from `library.json` in three fields.** A page has `private` when Diigo says whether it is, because a page that is new to the library could otherwise arrive as not private. A highlight has its place on the page in `original`. A page has `inbox` when Diigo has it as "read later". A highlight's `edited`, which `library.json` has too, is the date of its latest comment.

**Pages marked as read later go to the inbox.** The inbox replaces Diigo's Read Later. The bookmark file did not have the mark, so these pages came in as read, and the import moves them. One that the user has read since goes back to the inbox if the file is imported again. That is accepted for 27 pages, and the preview says how many will move.

**The result of the conversion, 2026-12-26:** 245,586 highlights read, 781 repeats made one, 11 empty ones left out, and 244,794 written, 304 with a note and 2,493 undated. The file has 36,784 bookmarks: 36,764 with highlights, and 20 that are only marked as read later, out of 27 with that mark. The file is 155 MB. Most highlights hold markup, and 4,703 without tags hold entities such as `&amp;`, which the Memex reader would show as they are. Another 166 have something like a tag that the Memex reader does not take for markup.

**Text from a converted file is always read as HTML.** The Memex reader has to guess, because Memex mixes plain text and markup. Diigo writes a literal `<` as `&lt;`, so there is nothing to guess. Entities are decoded even without tags, and such text keeps its line breaks. A tag with an attribute that the end cut off is removed, as in 29 highlights, and so are Word's `<o:p>` tags and the contents of styles and scripts. The original is kept whenever the text differs from it. A highlight that then has neither text nor a comment is left out, and the preview says how many. The Memex reader is unchanged.

**A trial of the import on the real files, without a library, 2026-12-26:** against the bookmark and Memex files, all pages in the converted file are already saved. The import adds 244,770 highlights and moves 27 pages to the inbox. No page changes in any other way. It leaves out 24 highlights that hold only empty tags. Reading takes 2.1 s and planning 0.5 s in Node. Both Memex files give the same result as before.

**In the CSV, a highlight starts at a line beginning `Highlight:`, and a note at `Sticky notes:`.** The file has no other structure. A sticky note belongs to the highlight before it, as all 298 do. A highlight that itself contains such a line is split in two, without losing text. Dates are UTC and tags are separated by commas; both were checked against the bookmark file. This is used only for the stored files.

**What the source lacks is left empty.** An undated highlight does not take its bookmark's date. Each highlight's place in the file is kept in `original`, and the details pane falls back on it, because ids would otherwise give a random order.

**Imports leave out addresses that have a deletion record.** Deleting a page leaves such a record, and so does changing its address. One rule therefore covers both, for every kind of file. The preview and the summary list what was left out. Saving a deleted page again by hand removes its deletion record, and the next import then adds its details and highlights. New highlights for a moved page are left out too. Recording where a page moved would avoid that, and can wait until sync needs it.

**One row of search text for each page.** A new table, `searchText`, holds the page key, the number of highlights, their text in lowercase, and their collections. The library page loads pages and these rows. The details pane, and list rows whose match is in a highlight, read highlights when shown, which takes 0.1 ms for a page. Two alternatives were measured: smaller highlight records still took 1.7 to 3.4 s to load, and searching from disk took 0.65 to 0.85 s for each search. A search index for any part of a word would be large and complicated, and scanning is well inside the limit.

**Highlights that arrive late cannot land in the wrong place.** Each read writes into the element made for that row or page, which is no longer shown if the user has moved on. The details pane draws the page's own details and buttons at once and only its highlights later. If it waited for them, a slow read would leave the buttons of the page before under a new choice.

Measured after task 3.3 with the full-size made-up library: the library page opens in 1.2 to 1.5 s, the slowest search takes 46 ms, a chosen page's highlights appear in 3 ms, and the page uses 214 MB after cleanup.

**`searchText` is written in one place.** Every change to highlights goes through one store function that updates the row in the same transaction. It is not in backups; restoring and the database upgrade build it. A test compares it with the highlights after every kind of change, because a wrong row would hide a page from search without a sign. The row of a page is always made again from its stored highlights, never patched. A restore writes the highlights first and then all rows once, as a backup has a page's highlights far apart. Upgrading a full-size library and opening it took 10 to 11 s, once; opening it again took 3.9 s before task 3.3. Restoring a library of that size into an empty one takes 21.7 s, and took 14.6 s without the rows.

**Export and the restore question stop loading highlights.** One needs only pages, the other only counts. Both use what the library page loads, and the number of highlights is the sum of the counts in `searchText`. That is more than they need, but it saves another way to read the library.

**Backups are built in a worker, in batches.** The hidden page starts a dedicated worker that reads 5,000 records at a time. The batches are separate transactions, and each one also reads the change counter. If it differs from the first, the backup starts again once and then fails with a message.

**The backup format stays the same.** The browser can only compute a SHA-256 of data held in one piece, and copies it to do so. A checksum for each piece, as in the trial, would need less memory but a new format version. It was to be used only if the worker needed more than 1.5 GB, and it does not.

Measured after task 3.5 with the full-size made-up library, whose backup is 420 MB before compression:

| | Before | In the worker |
| --- | --- | --- |
| Peak memory of the extension's process | 2.4 GB | 1.0 GB, or 1.1 GB when it starts again |
| Peak memory of the whole browser | 3.5 GB | 1.3 GB, or 1.4 GB when it starts again |
| Longest pause on an open page | 2.3 s | 10 to 20 ms |
| Time | 11 s | 10 s, or 14 s when it starts again |

The peak is about twice the size of the text, so it grows with the library. It would reach 1.5 GB at about 1.5 times this size. These are proportional shares of memory, read from the system every 25 ms, so the figures before are lower than the 4.1 GB in the first table, which was measured in another way.

The limits in the specs, measured in task 3.6 by `extension/tests/e2e/speed.spec.ts` with the same library, first alone and then with three other browser tests running:

| | Limit | Alone | With other tests |
| --- | --- | --- | --- |
| Open the library | 2 s | 1.3 s | 1.3 s |
| Open it at startup with a backup due | 2 s | 1.4 s | 1.7 s |
| Slowest search | 200 ms | 43 ms | 42 ms |
| Slowest search during a backup | 200 ms | 53 ms | 56 ms |
| Longest pause that a backup causes | 100 ms | 24 ms | 13 ms |

With the backup built on the page's own thread again, the longest pause is 644 ms and the test fails.

**The trial on a copy of the real library, task 5.2, 2026-12-27:** the backup made after task 5.1 was restored into an empty Chromium profile, and `diigo-import.json` was imported there with the build from task 5.1. It added 244,770 highlights, moved 27 pages to the inbox, and left out 24 highlights without text, as predicted. A separate script compared the backups from before and after with the file. No page lost or changed anything but the inbox mark, all 13,513 earlier highlights are the same, and every new one has the text, note, dates, place and page that the file gives. Importing the file again adds nothing. Three highlights show a malformed tag as text; what Diigo gave is kept.

| | Limit | Real library |
| --- | --- | --- |
| Open the library | 2 s | 1.1 to 1.3 s |
| Open it at startup with a backup due | 2 s | 1.3 s |
| Slowest search | 200 ms | 53 ms |
| Slowest search during a backup | 200 ms | 67 ms |
| Longest pause that a backup causes | 100 ms | 16 ms |

The preview took 2.8 s, the import 33 s, and a backup 11 s, at 78 MB. The profile was on a disk in memory, so a first start from a real disk may be slower.

**Restoring accepts any stamp.** The clock code refuses stamps more than a year ahead, which protects a sync from one bad device. A user's own backup is not a stranger's data, so restoring sets the clock to the latest stamp in the file. This is done in the store; the shared clock file is unchanged.

**Browser tests build with their own mode,** which gives them their own output folder.

## Risks / Trade-offs

- [`searchText` gets out of step] -> One writer, one transaction, and the test above.
- [An import leaves out a page the user wants back] -> The preview lists it, and it can be saved again by hand.
- [The database upgrade runs on the only live library] -> Back up first. The upgrade is one transaction and only adds a table.
- [14 automatic backups of about 78 MB, as measured in task 5.2, take about 1.1 GB] -> Accepted, and stated in the README. The 46 MB in the table above came from made-up text that compressed too well.

## Migration Plan

1. Keep the raw files from Diigo. The download is done.
2. Back up, install the faster build in the everyday profile, back up again, and compare the two files.
3. Restore that backup into a separate profile, import the highlights there, and compare the counts.
4. Import in the everyday profile, and make and check another backup.

To undo the import, restore the backup from step 2. An older build cannot be relied on to open the upgraded database, so to go back to one, restore a backup into it.
