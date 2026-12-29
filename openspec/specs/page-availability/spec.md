# page-availability Specification

## Purpose

Tells the user when a saved page has moved, is gone, or no longer holds its highlights, and helps them reach the text again, so that nothing in the library disappears without a word.

## Requirements

### Requirement: Highlights follow a page that moved
When the site redirects a saved address to another address that is not itself saved, the system SHALL look there for the saved page's highlights and draw those it finds, under the same rules as at the saved address. The panel SHALL say that the page was saved under another address, show that address, and say how many highlights were found.

#### Scenario: Same article at a new address
- **WHEN** the user opens a saved page from the library or by an old link, and the site redirects it to a new address that holds 5 of its 7 highlights
- **THEN** the 5 are drawn, and the panel shows the saved address and says that 5 of 7 were found

#### Scenario: Something else at the new address
- **WHEN** a saved address with highlights leads to a page that holds none of them
- **THEN** nothing is drawn, and the panel says that the saved address now leads here and that none of its highlights are on this page

#### Scenario: Later visit straight to the new address
- **WHEN** highlights were found at a new address, and the user later opens that address directly
- **THEN** they are drawn, and the panel says the same as before

#### Scenario: Page that many addresses lead to
- **WHEN** saved addresses have led to a sign-in page or a home page that holds none of their highlights, and the user later opens that page directly
- **THEN** the extension shows nothing there

#### Scenario: New address is saved too
- **WHEN** a saved address leads to another page in the library
- **THEN** that page shows its own highlights only, and neither page is changed

### Requirement: The user decides whether it is the same page
Where at least one highlight was found, the panel SHALL offer to use the new address for the saved page, and to say that it is not the same page. The system MUST NOT change a saved address in any other case without the user editing it.

#### Scenario: Use the new address
- **WHEN** the user chooses to use the new address
- **THEN** the page is in the library once, under the new address, with its highlights, notes, tags, collections, dates, and inbox state as they were

#### Scenario: Not the same page
- **WHEN** the user says that it is not the same page
- **THEN** the highlights and the message disappear from it, and do not come back on later visits to it

#### Scenario: New address was saved meanwhile
- **WHEN** the new address was saved in another tab before the user chooses to use it
- **THEN** the panel says that it is already in the library, and nothing changes

### Requirement: Say when a page is gone or refused
When a saved page with highlights answers with an error, the panel SHALL say so, and list the highlights with their notes. It SHALL call a page gone only for the answers 404 and 410. For other errors it SHALL say that the site did not show the page and that this may be temporary.

#### Scenario: Gone
- **WHEN** the user opens a saved page with highlights and the site answers 404
- **THEN** the panel says that the page is gone, and its highlights and notes can be read there

#### Scenario: Refused
- **WHEN** the site answers 403, 429, or 503
- **THEN** the panel says that the site did not show the page, and does not call it gone

### Requirement: Say when a page no longer holds its highlights
When a saved page loads without an error and none of its highlights are found once the system has finished looking, the panel SHALL say that none of them are on the page, and that it may have been replaced or need the user to sign in. It MUST NOT say so while it is still looking.

#### Scenario: Replaced page
- **WHEN** a saved page now shows different text, and the search has ended
- **THEN** the panel says so in one sentence above the list of highlights

#### Scenario: One highlight left
- **WHEN** at least one highlight is found
- **THEN** the sentence is not shown, and the missing ones are marked as before

### Requirement: Link to an archived copy
The system SHALL link to the copy in the Internet Archive that is closest to the day the page was saved, or to the latest if that day is not known. The link SHALL be in the panel in each case above where highlights were not found, and in the popup and the library details of every saved page. Beside it, the panel SHALL say that opening it sends the page's address to the archive. Nothing MUST be sent before that.

#### Scenario: Page saved in 2014
- **WHEN** the user opens the link for a page saved on 3 May 2014 that is now gone
- **THEN** a new tab asks the archive for the copy closest to that day

#### Scenario: Highlights on the copy
- **WHEN** an archived copy of a saved page is open and holds highlighted text
- **THEN** the highlights are drawn on it, whether or not it was opened with this link

#### Scenario: No request by itself
- **WHEN** the panel, popup, or library shows the link
- **THEN** the extension has made no network request

### Requirement: Popup recognizes a page saved under another address
On an unsaved page where highlights of a saved page were found, or that a saved address has just led to, the popup SHALL say under which address the page is saved, and offer to use this address for it. Saving it as a separate page SHALL stay possible.

#### Scenario: Moved page without highlights
- **WHEN** the user opens a saved page that has no highlights, the site redirects it, and the user opens the popup
- **THEN** the popup shows the saved address and offers to use this one instead

### Requirement: The library shows what the last visit found
The details of a page SHALL say, with the date, if the last visit found that it was gone, refused, led to another address, or held none of its highlights. The note SHALL go when a later visit finds the page in order. The system MUST NOT visit pages by itself to find out.

#### Scenario: Gone
- **WHEN** the user opened a saved page yesterday and it was gone
- **THEN** its details in the library say so, with the date

#### Scenario: Back again
- **WHEN** the user opens it again and it loads with a highlight
- **THEN** the note is gone

#### Scenario: Restored library
- **WHEN** a backup is restored
- **THEN** no such notes are shown until pages are visited again

### Requirement: Blocked sites are left alone
On a site where highlighting is off, the system MUST NOT look for highlights of a moved page, show any of these messages on the page, or keep a record of what a visit found. The same SHALL hold when the saved address is on such a site.

#### Scenario: Leads to a blocked site
- **WHEN** a saved address leads to a site that is turned off
- **THEN** nothing is shown on the page, and nothing about the visit is stored
