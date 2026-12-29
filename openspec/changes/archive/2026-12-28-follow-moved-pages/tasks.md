# Tasks

Every task keeps `npm test` and `npm run e2e` passing.

## 1. Knowing where an address leads

- [x] 1.1 Add `webNavigation`; verify by updating an installed copy in a scratch profile that the extension stays enabled, and that Chrome lists no new warning
- [x] 1.2 Add the `visits` table with its index, and the store functions to write, read, dismiss and clear a record; verify with unit tests, also that deleting a page, changing its address, and restoring a backup remove records, that nothing here counts as a change to the library, and that a version 3 library opens unchanged
- [x] 1.3 Note redirects from saved addresses in the worker; verify with browser tests for a plain click in the library, a link in the same tab, a chain of redirects to another site, and a worker that is stopped in between, and that addresses that are not saved leave no trace

## 2. The page and its panel

- [x] 2.1 Decide which saved page a tab stands for, in one tested function, and use it for showing, making and removing highlights; verify with unit tests for every case in design.md, blocked sites included, and with browser tests for the scenarios in the `page-highlighting` delta
- [x] 2.2 Report the status and the result of the final look, and store what is wrong; verify with unit tests for the checks on the message, and with browser tests that an ordinary visit writes nothing and clears an old record
- [x] 2.3 Show the messages for moved, gone, refused and replaced pages; verify each scenario with browser tests, by keyboard and with the status announced, and check the contrast
- [x] 2.4 Add **Use this address** and **Not the same page**; verify all three scenarios with browser tests, and compare the library before and after an update

## 3. The archived copy

- [x] 3.1 Add one function that makes the link and one that reads the address from it; verify with unit tests for pages with and without a date, for addresses with a query, and that only `http` and `https` addresses give a link
- [x] 3.2 Put the link in the panel, the popup and the library details, and draw highlights on archived copies; verify with browser tests against a made-up archive, also that nothing is requested before the click, and once by hand on a real copy of a public test page

## 4. Popup and library

- [x] 4.1 Have the popup say that a page is saved under another address and offer the update; verify with browser tests, with and without highlights, and that saving it separately still works
- [x] 4.2 Show in the library details what the last visit found; verify with browser tests that it appears with its date and goes after a good visit
- [x] 4.3 Describe the messages, the archive link and the new permission in `extension/README.md`; verify against the finished build

## 5. The whole

- [x] 5.1 With a restored copy of the library in a separate profile, open about 40 public pages, among them moved, gone and replaced ones; verify that no update is offered where the page is another one, and record the counts in design.md, with no addresses or text
- [x] 5.2 With the user, back up, install the build in their everyday profile, and open a moved page; verify that a new backup differs only by what they changed
  - Done 2026-12-28. The user installed the build in their everyday profile, and backups before and after were the same. The moved page was opened in a copy of the library in a separate profile, with the same build: besides that page's address, only places of imported highlights were stored.
- [x] 5.3 Run `npm test` and `npm run e2e`, and verify that all pass and that no file to be committed holds anything from `imports/` or a secret
