# Design

## Context

See proposal.md for motivation. There is no code in this repository yet. Constraints:

- The supplied exports hold 57,961 entries, or 57,048 distinct pages, with 13,513 highlights and notes. One page has 129 highlights.
- With that data in Seen's IndexedDB store, a page lookup took 0.05 ms, loading everything 0.5 s, and scanning all text 3 to 9 ms.
- Chrome stops the background worker when it is idle, and it cannot create the object URLs that file downloads need.
- A sync server comes later. Records must already be mergeable, so that adding it needs no data conversion.

## Goals / Non-Goals

**Goals:**
- A backup that has been proven to restore, before real data goes in.
- A record shape that later stages (drawing highlights, sync) can use unchanged.
- One matching rule for saving, the icon, and import.

**Non-Goals:**
- A plugin system for importers, or a storage layer that hides IndexedDB.
- Publishing in the Chrome Web Store. The MVP is loaded unpacked.

## Decisions

**Same tools as Seen: WXT, TypeScript, Dexie, Vitest, Playwright, ESLint.** They are proven there, and shared code moves across easily. The interface is plain DOM and CSS, following the mockups. A framework was considered; three small screens do not need one.

**Copy `normalize.ts` and `hlc.ts` from Seen, with their tests.** Record the source commit in each file header. A shared package was considered and deferred until both projects settle. Seen has uncommitted work, so copy only these two files.

**Separate tables, not one record per page.**

| Table | Key | Indexes | Holds |
| --- | --- | --- | --- |
| `pages` | normalized address | `inbox`, `savedAt` | url, title, description, tags, collection ids and the date added to each, private, inbox, saved date, authors in order, publication, published date, accessed date, preview image link |
| `annotations` | id | `pageKey` | quote, note, color, dates, position data, source, collection ids |
| `collections` | id | none | name, parent id |
| `meta` | name | none | device id, last clock stamp, change counter, settings, backup status |

Pages, annotations, and collections carry a change stamp for each editable field and a deletion stamp, as in Seen. Highlights are separate so that later sync does not lose one of two added on different computers. Position data is stored exactly as Memex wrote it.

**The fewest permissions.** `webNavigation` is not needed, because tab updates also report in-page address changes. `storage` is not needed, because everything is in IndexedDB.

**A stable extension ID.** Chrome ties the library to the extension ID, and an unpacked extension's ID depends on its folder. The manifest therefore includes a fixed public `key`, so moving or rebuilding the folder does not leave the library behind. The matching private key is not kept in the repository.

**Search by scanning in memory.** The library page loads all records once and builds one lowercase string for each page, including its highlights. Every word must be a substring. A search index was considered; at the measured speed it would add size and complexity for no visible gain. Only visible rows are put in the page. The popup never loads the library: it uses keyed lookups and a cached tag count list.

**Change notices.** Each write increases the change counter in the same transaction, then sends a message. The worker refreshes icons and open library pages reload affected records. The counter also tells automatic backup whether anything changed.

**Import runs in the settings page,** which is not stopped when idle. Parsing and matching finish in memory first and produce the preview. The write is a single transaction, which gives "all or nothing". One small dedicated reader handles Diigo and browser files, because both use the Netscape bookmark format. An HTML parser was rejected: Diigo does not escape titles such as `The <INPUT> element` or quotes inside addresses, and a parser would cut them short. Memex annotation ids are kept, which makes repeated imports harmless. Memex stores most highlights as HTML, so they are converted to plain text for display and search, and the markup is kept beside it but never rendered. If the library changes after the preview, the write is refused and the preview is worked out again.

**Backup format.** Gzipped JSON lines: a header line (format name, version, creation time, table counts), one line for each record, and a final line with a SHA-256 of everything before it. A missing or wrong final line means the file is damaged. Lines were chosen over one large JSON document so that the file can be written and read as a stream. The file is readable with ordinary tools if the extension is ever lost.

**Backups are written with the downloads API** to a fixed subfolder of the download folder, from an offscreen document that builds the file. The backup counts as successful only when Chrome reports the download complete at the expected size. Alternatives: writing directly to a chosen folder needs permission that can lapse in the background; uploading to a cloud provider needs an account connection for each provider. Any sync tool can watch the folder.

**Daily schedule through `chrome.alarms`,** checked hourly and at startup against the last success time and the change counter, so a missed day is caught up.

**Restore writes in one transaction.** The file is fully read and checked before the transaction starts. The safety backup must complete first.

**Nested collections hold a parent id.** Each collection has one parent or none, and there is no depth limit. A stored path was considered; it would have to be rewritten for every collection below one that moves. Names stay unique across the whole library, as now, so the popup and import can keep finding a collection by name. The store refuses a parent that is the collection itself or is below it. Reading also tolerates a loop or a missing parent by showing the collection at the top level, because a later sync could merge two valid moves into a loop.

**A collection's view includes the collections inside it.** Each page is listed and counted once. Showing only a collection's own pages was considered, but a parent used purely for grouping would then look empty.

**Publication details are ordinary page fields.** They have change stamps like the rest. Authors and publication join the search text. They are shown but not editable, since nothing except import fills them yet.

**Preview images are stored as links and never loaded.** Loading them would tell other sites when the user browses the library, and would be the extension's first network requests. Downloading copies can be decided later.

**`library.json` version 2.** It adds a top-level list of collections with their parents, and the new fields on pages and highlights. The reader accepts versions 1 and 2. The extraction script is corrected in the user's Memex folder, not in this repository, because it is used once and depends on that folder. It looks up collection names across both browsers' data, since one browser holds parents whose names are only in the other. It leaves out collections with no pages in or below them, and links to collections whose name is found nowhere, instead of inventing a name. It writes a new file and leaves the old one in place.

**Nothing is left out silently.** The extraction script prints every table and field it does not copy. The Memex reader keeps a list of the fields it knows, and the preview names any other field, plus known ones that are skipped on purpose such as page text, with the number of pages or highlights that have it.

**Importing again fills gaps.** The new page fields follow the existing rule: what is already there wins and empty fields are filled. A highlight already in the library gains collections but is otherwise untouched. An existing collection gains a parent only if it has none.

**Existing libraries and backups are upgraded.** The database moves to version 2, and the upgrade gives existing records empty values for the new fields, stamped with the record's oldest stamp so that any real value counts as newer. Backups move to format version 2, because an older extension would drop the new fields. Version 1 backups can still be restored, through the same conversion.

## Risks / Trade-offs

- [The database upgrade runs on the user's only live library] -> Make and check a backup before installing the new build. The upgrade is one transaction, tested at full size on made-up data and then on a restored copy of the real backup.
- [Importing again brings back tags, collections, or nesting the user has since removed] -> This is how combining already works. The preview shows the counts first.

- [The backup file is not encrypted and includes private bookmarks and notes] -> Say so beside the backup button. Encrypting in the cloud tool is possible until built-in encryption is added.
- [Removing the extension deletes the library] -> Say so in settings, and keep automatic backup on by default.
- [Backups stay on the same disk unless the user syncs the folder] -> The user copies or syncs the folder with their own tool; the status only claims that the file was written.
- [Chrome may ask where to save each file if that browser setting is on] -> Detect a cancelled or renamed download, report it, and explain the setting.
- [A 57,000-page transaction may be slow or use much memory] -> Write in batches inside the one transaction, and test at full size before the real import.
- [Some imported addresses contain what look like access tokens] -> They stay on this computer and in backups. Handling them is left for sync, and noted in the README.
- [Memex's cached page text is not imported] -> It remains in the extracted Memex folder, which must be kept.
- [Two copies of the shared code can drift apart] -> Source commit in the header; make a package later.

## Migration Plan

1. Build, load unpacked, and check that the extension ID matches the fixed one.
2. Prove backup and restore with generated data at full size.
3. Import Memex, then Diigo. Compare the counts with those above.
4. Back up, restore into a separate browser profile, and compare the two libraries.

For the added Memex details:

1. Make a backup, then restore it into a separate profile that runs the new build, and import the corrected file there. Compare it with the raw Memex data.
2. Only then update the extension in the everyday profile, import the corrected file, and make another backup.

To undo a bad import, restore the backup made before it. The original files in `imports/` are never changed.
