# Tasks

## 1. Foundations

- [x] 1.1 Try custom highlights from a content script on a made-up page, on the oldest supported Chrome if it can be had: drawing, matching a click, whether the page's scripts can see them or anything in a closed shadow root, and whether hidden text can be recognized; verify by recording the answers in design.md, and stop if drawing does not work
- [x] 1.2 Add `blockedSites` to the settings, with the function that matches a host name and store functions to block and unblock; verify with unit tests for each scenario of "What a site covers", two changes at once, a round trip through a backup, and an older backup without the list
- [x] 1.3 Add `addHighlight`, `removeHighlight`, and `setSelector` to the store; verify with unit tests that the page and highlight are stored together or not at all, that a saved page and its inbox state stay as they are, that repeats add nothing, that the search text follows, and that a stored selector is never replaced
- [x] 1.4 Mark highlights that were removed on their own, leave them out of imports, and count them in the preview and summary; verify with unit tests for both scenarios of "Removed highlights stay removed", also after a move and after a restore, and update the README's part on importing again

## 2. Finding text

- [x] 2.1 Write the squeezing of text with its map back to the original, without a DOM; verify with unit tests for spaces, quotes, dashes, invisible characters, and characters that become longer or take two code units
- [x] 2.2 Add `approx-string-match` at a fixed version, and write the search in the order given in design.md; verify with unit tests for same, similar, and missing text, the limits of 0.8, 20 and 5,000 characters, ties with and without surroundings, and nearly identical neighbors, and confirm that the tests fail when the minimum score is lowered to 0.5

## 3. On the page

- [x] 3.1 Add the content script and the worker's messages for it, with checks of shape, sender, and address; verify with unit tests that malformed messages and messages not meant for pages are refused, and with a browser test that a blocked site gets no highlights and offers nothing
- [x] 3.2 Draw a page's highlights, with the repeated search, the time limits, address changes, and updates from the library; verify each scenario of "Draw highlights on return" and "Never draw a highlight in the wrong place" with browser tests
- [x] 3.3 Store the position of imported highlights once found; verify both scenarios with browser tests, and that a second visit changes nothing in the library
- [ ] 3.4 Add the bar for selected text, the shortcut, and saving the page with the highlight; verify each scenario of "Highlight selected text", "Highlight by keyboard" and "Highlighting saves the page" with browser tests, or, where the browser under test cannot press an extension shortcut, by calling its handler and once by hand
- [x] 3.5 Add removing a highlight by clicking it; verify with browser tests that it asks first, that the library follows, and that highlighted links still work
- [x] 3.6 Add the panel, with the state of each highlight, jump, remove, and its shortcut; verify each scenario of "Panel on the page", "Account for highlights that are not drawn" and "Remove a highlight" with browser tests, by keyboard, with 500 highlights, and on a page with styles of its own that would break it, and check its contrast
- [x] 3.7 Verify "Pages stay responsive" and "Visits stay private" with browser tests, and confirm that the first fails when the work is not split up

## 4. Popup and settings

- [x] 4.1 Add the switch for the current site to the popup, for saved and unsaved pages; verify each scenario of "Turn a site off" with browser tests, with two tabs of the site open
- [x] 4.2 Add the list of blocked sites to the settings page; verify both scenarios of "Manage blocked sites" with browser tests, by keyboard
- [x] 4.3 Update `extension/README.md` for highlighting, the panel, the shortcuts, blocked sites, tabs that need a reload after an update, what Chrome's warning means, and what a site can see; verify it against the build

## 5. Going live

- [ ] 5.1 With the user, and a restored copy of the library in a separate profile, open about 20 real pages; verify by eye that no highlight is in a wrong place, and record in design.md how many were drawn, missing, and tied, with no addresses or text
- [ ] 5.2 With the user, back up, install the build in their everyday profile, make a highlight, return to it, and remove it; verify that a new backup holds the library as before, apart from that and from positions stored on the pages visited
- [ ] 5.3 Run `npm test` and `npm run e2e`, and verify that all pass and that no file to be committed holds anything from `imports/` or a secret
