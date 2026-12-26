# Extension

Saves web pages to a library kept in your browser. There is no account and no server, and it makes no network
requests of its own.

## Install

Needs Node 24 or newer.

```bash
cd extension
npm install
npm run build
```

1. Open `chrome://extensions` and turn on **Developer mode**.
2. Choose **Load unpacked** and pick `extension/.output/chrome-mv3`.
3. Pin the icon: an outlined ribbon means the page isn't saved, a filled one with a check means it is.

To update, choose **Back up now** in the library, build again, and press the reload button on the extension's card.
The first start after an update may take several seconds while the library is brought up to date. **Do not remove the extension to
update it: removing it deletes the library.** The extension's ID is fixed, so moving this folder and loading it
again keeps the library.

## Bring in existing bookmarks

Open the library, then **Settings, import and restore**, and choose a file under Import:

- the `.html` file from Diigo's Chrome-format export (unzip it first) or from a browser's bookmark manager;
- `library.json`, extracted from Memex 1, in version 1 or 2 of its layout.

A preview shows what will be added before anything changes. Importing the same file twice adds nothing. When a
page is already in the library, its title, address and description are kept, and tags and collections are
combined. Import Memex first if you prefer its titles to Diigo's.

From Memex 1 the import keeps titles, descriptions, dates, tags, Spaces as collections with their nesting, authors,
publication details, the address of the preview image, and highlights and notes with the collections they are in.
Preview images are never loaded, as that would tell the site. The preview names anything else that the file holds,
such as saved page text, and it is not imported.

Importing a fuller file later adds the missing details to pages you already have. It also puts back tags and
collections that you have removed since, if the file has them.

Some saved addresses contain what look like access tokens. They stay in this browser and in backup files.

## Collections

Open a collection and choose **Move** to put it inside another one or back at the top level. A collection lists its
own pages, those in the collections inside it, and pages with a highlight in any of them. Deleting a collection
keeps its pages, and moves the collections inside it up a level.

## Back up

Backups go to `ineedaname-backups` inside Chrome's download folder: once a day if something changed, and
whenever you choose **Back up now**. The 14 newest automatic ones are kept, and others are never deleted. Copy
or sync that folder to keep backups somewhere other than this computer.

- Backups are not encrypted, and they include private pages and notes.
- If Chrome's "Ask where to save each file before downloading" is on, backups may wait for an answer. A failed
  or misplaced backup shows a warning in the library. A misplaced file is left where it is, and the next automatic
  try is a day later.
- Clearing Chrome's download history leaves the files in place, but the extension can then no longer delete the
  old automatic ones.

## Restore

Under **Restore**, choose a `library-....jsonl.gz` file. It is checked for damage first, and its date and contents
are shown. Restoring replaces the library, after backing up the current one.

The file is gzipped text with one JSON record per line, so it can be read without the extension. The layout is
described in `src/backup/format.ts`. Backups from older versions can be restored; an older version of the extension
refuses newer backups.

## Develop

| Command | What it does |
| --- | --- |
| `npm test` | Type check, lint and unit tests |
| `npm run e2e` | Builds, then runs the browser tests in throwaway profiles |
| `npm run dev` | Runs in a separate browser and reloads on change |

`npm run build` writes to `.output/chrome-mv3`. If your own browser loads the extension from there,
it picks up the new build the next time it starts or reloads. Back up first, or build in a copy of this folder.
`npm run e2e` builds into `.output/chrome-mv3-e2e` instead, so it never touches that build.

Browser tests need Playwright's Chromium: `npx --no-install playwright install chromium`.

`src/url/normalize.ts` and `src/store/hlc.ts` are copies from the Seen extension. Change them there first.
