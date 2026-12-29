# Extension

Saves web pages to a library kept in your browser, and highlights text on them. There is no account and no server, and it makes no network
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

Chrome says that the extension can read and change your data on all websites. It needs that to show your highlights as
soon as a page opens. You can [turn it off for a site](#turn-highlighting-off-for-a-site). It also uses Chrome's
`webNavigation` permission, to notice when a saved address leads to another one. Addresses that aren't in your library are not stored.

To update, choose **Back up now** in the library, build again, and press the reload button on the extension's card.
The first start after an update may take several seconds while the library is brought up to date. **Do not remove the extension to
update it: removing it deletes the library.** The extension's ID is fixed, so moving this folder and loading it
again keeps the library.

After installing or updating, reload the tabs that were already open. Highlighting does not work in them until then.

## Highlight

Select text on a page and choose **Highlight**, or press Alt+H. If the page isn't saved yet, it is saved to your inbox.
Text in fields and editors can't be highlighted.

Your highlights are drawn again when you come back, and so are those imported from Diigo and Memex. A tab at the right
edge of the page says how many there are. Choose it, or press Alt+Shift+H, to open the panel, which lists them with
their notes. Choose one there to go to it. Escape closes the panel.

Highlights that are not drawn come first in the panel, with the reason:

- **No longer on this page:** the text is gone or has changed too much. The extension looks for 15 seconds before it says so,
  because many pages load text late. Opening the panel looks again.
- **This text is on the page more than once:** nothing says which one was meant. This happens only to imported highlights.

To remove a highlight, click it on the page, or use the panel. All highlights stay in the library until you remove them,
whether or not they are still on their page.

The shortcuts can be changed at `chrome://extensions/shortcuts`. If one does nothing, another extension may have taken it.

Highlighting does not work in PDFs or inside frames. A site's own scripts can find out which text is highlighted on
their page, but not your notes or tags.

The first time an imported highlight is found, its place on the page is stored. A visit can therefore change the library,
and lead to a backup.

### When a page has moved, is gone, or has changed

The panel then says so above the list, and the library shows it in the page's details until a visit finds the page in order.

- **Saved under another address:** the site sent you from the saved address to a new one, and some of your highlights are
  there. They are drawn, and new ones are added to the saved page. **Use this address** changes the page's address in your library and
  nothing else. **Not the same page** takes the highlights off, and they don't come back there.
- **Saved address leads here:** the site sent you to a page with none of your highlights, such as its home page.
- **Page gone:** the site answered 404 or 410.
- **Page not shown:** the site answered with another error. It may be temporary, or you may need to sign in.
- **Page has changed:** the page is there, but none of your highlights are.

For a moved page without highlights, open the popup to use the new address. Moves that a script on the page makes are not noticed.

**Look for a copy in the Internet Archive** is in the panel in these cases, and for every saved page in the popup and the library. It asks for
the copy closest to the day you saved the page, and there may be none. It sends the page's address to archive.org, but only when you
choose it. Your highlights are drawn on archived copies too.

### Turn highlighting off for a site

Untick **Highlighting on ...** in the popup, or add the site under **Settings**. This covers every site below it too, such
as `mail.example.com` for `example.com`. The extension then does not read the site's pages. Your highlights on them stay in
the library, and saving still works. No site is turned off at first, so do this for your bank and your mail if you want to.

## Bring in existing bookmarks

Open the library, then **Settings, import and restore**, and choose a file under Import:

- the `.html` file from Diigo's Chrome-format export (unzip it first) or from a browser's bookmark manager;
- `library.json`, extracted from Memex 1, in version 1 or 2 of its layout;
- `diigo-import.json`, which holds your Diigo highlights. See [Diigo highlights](#diigo-highlights) for how to make it.

A preview shows what will be added before anything changes. Importing the same file twice adds nothing. When a
page is already in the library, its title, address and description are kept, and tags and collections are
combined. Import Memex first if you prefer its titles to Diigo's.

From Memex 1 the import keeps titles, descriptions, dates, tags, Spaces as collections with their nesting, authors,
publication details, the address of the preview image, and highlights and notes with the collections they are in.
Preview images are never loaded, as that would tell the site. The preview names anything else that the file holds,
such as saved page text, and it is not imported.

Importing a fuller file later adds the missing details to pages you already have. It also puts back tags and
collections that you have removed since, if the file has them. Highlights that you removed stay removed.

Every import leaves out pages that you deleted, and entries with the old address of a page whose address you changed.
Their highlights are left out too, even new ones. The preview and the summary list these entries. To bring a deleted
page back, save it again yourself, then import the file again to add its details and highlights.

Some saved addresses contain what look like access tokens. They stay in this browser and in backup files.

### Diigo highlights

Diigo's bookmark export has no highlights. Two scripts get them from Diigo's API and turn them into a file to import.
They need `curl`, a Diigo API key, and a CSV export from Diigo, because the API leaves out files stored on Diigo, such
as PDFs.

1. Create a file named `.env` in the root of the repo, one level above this folder, with your sign-in details:

   ```bash
   DIIGO_USER='...'
   DIIGO_PASSWORD='...'
   DIIGO_API_KEY='...'
   ```

2. Put the CSV export in `imports/`, also in the root of the repo. Keep its name, which has `_csv_` in it, and have
   only one there.
3. In this folder, run `npm run diigo-download -- 15`. The number is the most requests to make this time. Each one
   gets up to 100 bookmarks, and there are 7 seconds between them, so 10,000 bookmarks take about 12 minutes. Run it
   again, with a higher number if you like, until it says "Everything is downloaded." It continues where it stopped.
4. Run `npm run diigo-convert`. It writes `imports/diigo-import.json` and shows how many highlights it has.
5. Import the `.html` bookmark file first, if you haven't yet: `diigo-import.json` has only the pages with highlights
   and those marked as read later. Then import `diigo-import.json`.

Git ignores `.env` and `imports/`. The scripts send your sign-in details to Diigo only, and never print them. What
they download is private, so don't share it.

Highlights are added to the pages you already have, with their comments as notes. They show as plain text, with the
original markup kept. The API gives no colors or positions, and highlights from the CSV also have no dates. Those are
listed in their original order.

Pages marked as read later in Diigo go to your inbox, and the preview says how many. All other imported pages skip
it. If you import the file again, marked pages that you have read since go back to the inbox.

To add newer highlights later, move `imports/diigo-api` somewhere else, because the script does not download again
what is already there. Then repeat steps 2 to 4 and import the new file. New pages, new highlights, and comments on
highlights that had no note are added. As with any import, tags you removed come back, and pages that are private in
Diigo become private again. No highlights are removed, and no notes are replaced.

## Collections

Open a collection and choose **Move** to put it inside another one or back at the top level. A collection lists its
own pages, those in the collections inside it, and pages with a highlight in any of them. Deleting a collection
keeps its pages, and moves the collections inside it up a level.

## Back up

Backups go to `ineedaname-backups` inside Chrome's download folder: once a day if something changed, and
whenever you choose **Back up now**. The 14 newest automatic ones are kept, and others are never deleted. Copy
or sync that folder to keep backups somewhere other than this computer.

- Backups grow with the library. With 57,000 pages and 258,000 highlights, each is about 78 MB, so the 14 automatic
  ones take about 1.1 GB.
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
| `npm run e2e:edge` | The same in the Microsoft Edge that is installed, also in throwaway profiles |
| `npm run dev` | Runs in a separate browser and reloads on change |
| `npm run diigo-download`, `npm run diigo-convert` | See [Diigo highlights](#diigo-highlights) |

`npm run build` writes to `.output/chrome-mv3`. If your own browser loads the extension from there,
press the reload button on its card right after building. A restart is not enough: Chrome then shows the new pages
but keeps running the old background worker. Back up first, or build in a copy of this folder.
`npm run e2e` builds into `.output/chrome-mv3-e2e` instead, so it never touches that build.

To run `npm test` before every push, turn on the hook once in each clone, from the root of the repo:
`git config core.hooksPath .githooks`. It checks the files as they are now, committed or not.

The browser tests with a full-size library run last, one at a time, and only if the others pass. Close other heavy
programs first, as one of them measures speed. To run only the others, which take about a minute, use
`npm run e2e -- --project=quick`. `e2e:edge` takes the same options. A new test with a full-size library needs `full-size` in its name.

Browser tests need Playwright's Chromium: `npx --no-install playwright install chromium`.

`src/url/normalize.ts` and `src/store/hlc.ts` began as copies from the Seen extension. They are separate now, so change them here
without changing Seen.
