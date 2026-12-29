# page-highlighting Specification

## Purpose

Lets the user mark text on web pages, see those marks again on later visits, and know which of them the page no longer holds.

## Requirements

### Requirement: Highlight selected text
The system SHALL offer to highlight text that the user selects on a web page, and SHALL store the highlight with its text and date. It MUST NOT offer this for text in a field or editor.

#### Scenario: Highlight
- **WHEN** the user selects text and chooses Highlight
- **THEN** the text is drawn as a highlight, and the library shows it under that page

#### Scenario: Selection ends
- **WHEN** the selection ends without a highlight being made
- **THEN** the offer is gone

#### Scenario: Typing in an editor
- **WHEN** the user selects text in a field or an editable part of a page
- **THEN** nothing is offered

#### Scenario: Same text again
- **WHEN** the user highlights a passage that is already highlighted from start to end
- **THEN** no second highlight is made

#### Scenario: Highlight cannot be stored
- **WHEN** storing the highlight fails
- **THEN** the page shows the reason, and nothing is drawn as if it had been saved

### Requirement: Highlight by keyboard
The system SHALL provide a keyboard shortcut that highlights the selected text, and SHALL announce the result to screen readers.

#### Scenario: Shortcut
- **WHEN** the user selects text and presses the shortcut
- **THEN** the text is highlighted without using the mouse

#### Scenario: Nothing selected
- **WHEN** the user presses the shortcut with no text selected
- **THEN** the system says that there is nothing to highlight, and changes nothing

### Requirement: Highlighting saves the page
Highlighting on a page that is not in the library SHALL save the page as a new save would, together with the highlight or not at all, and SHALL tell the user. On a saved page, the page's own details and its inbox state SHALL stay as they are.

#### Scenario: Unsaved page
- **WHEN** the user highlights text on a page that is not saved
- **THEN** the page is in the inbox with its title, private or not according to the setting, and the toolbar icon shows it as saved

#### Scenario: Page already read
- **WHEN** the user highlights text on a saved page that is marked as read
- **THEN** the page stays marked as read

#### Scenario: Address changes meanwhile
- **WHEN** the site moves to another address between the selection and the save
- **THEN** the highlight is not stored under the wrong page

### Requirement: Highlights go to the page that is already saved
Where the panel shows highlights that were found for a page saved under another address, or the page is an archived copy of a saved page, a new highlight SHALL belong to that saved page, and removing one SHALL remove it from there. The system MUST NOT save a second page.

#### Scenario: Moved page
- **WHEN** highlights of a saved page were found at its new address, and the user highlights more text there
- **THEN** the new highlight is listed with the others under the saved page, and the library has no second page

#### Scenario: Archived copy
- **WHEN** the user highlights text on an archived copy of a saved page
- **THEN** the highlight belongs to the saved page

#### Scenario: Not the same page
- **WHEN** the user has said that it is not the same page, and highlights text there
- **THEN** the page is saved as a page of its own, as on any unsaved page

### Requirement: Draw highlights on return
The system SHALL draw a page's highlights when the user visits it, wherever they were made, without changing the page's content or layout.

#### Scenario: Return to a page
- **WHEN** the user opens a page with a highlight made earlier
- **THEN** the same text is drawn as a highlight

#### Scenario: Imported highlight
- **WHEN** the user opens a page with a highlight imported from Diigo or Memex, and its text is on the page once
- **THEN** that text is drawn as a highlight

#### Scenario: Text that loads late
- **WHEN** highlighted text appears 10 seconds after the page has loaded
- **THEN** it is drawn as a highlight

#### Scenario: In-page navigation
- **WHEN** a site changes to the address of another page without reloading
- **THEN** the first page's highlights are gone and the other page's are drawn

#### Scenario: Changed elsewhere
- **WHEN** a page is deleted, or gains highlights from an import, while it is open in a tab
- **THEN** the highlights drawn in that tab are updated

### Requirement: Never draw a highlight in the wrong place
The system SHALL draw a highlight only on visible text that is the same as the stored text, apart from spacing and the style of quotes and dashes, or that differs in at most a fifth of its characters. Text under 20 characters MUST be the same, and where the text around it was stored, that MUST still match on at least one side. Where nothing qualifies, the system MUST NOT draw it.

#### Scenario: Small edit
- **WHEN** a few words in a long highlighted passage have been changed
- **THEN** the changed passage is drawn as a highlight

#### Scenario: Passage replaced
- **WHEN** the page holds only a loosely similar passage
- **THEN** nothing is drawn for that highlight

#### Scenario: Short text changed
- **WHEN** a highlighted text of 10 characters differs in one of them
- **THEN** nothing is drawn for that highlight

#### Scenario: Short text in another word
- **WHEN** "art" was highlighted here, its passage is gone, and the page now has the word "start"
- **THEN** nothing is drawn for that highlight

#### Scenario: Short text at the edge of the page
- **WHEN** a short highlight is the first text on the page, and the text after it changes
- **THEN** it is still drawn as a highlight

#### Scenario: Neighbor in a list
- **WHEN** a highlight made here was on an entry in a list, the entry is gone, and the one next to it is nearly the same
- **THEN** nothing is drawn for that highlight

#### Scenario: Hidden copy
- **WHEN** the text is on the page twice, and one copy is hidden
- **THEN** the visible copy is drawn as a highlight

### Requirement: Text that is on the page more than once
When a highlight fits several places, the system SHALL choose by the text around it and its position, as far as they were stored. If that does not settle it, the system MUST NOT guess, and SHALL say that the text is there more than once.

#### Scenario: Made here
- **WHEN** the user highlights the second of two equal words and returns later
- **THEN** the second is drawn as a highlight, and not the first

#### Scenario: Imported with its text only
- **WHEN** an imported highlight has no stored surroundings and its text is on the page twice
- **THEN** neither is drawn, and the list says that the text is there more than once

### Requirement: Panel on the page
On a page with highlights, the system SHALL show a collapsible panel that lists all of them with their notes, those that are not drawn first. It SHALL start collapsed, and then show how many highlights there are and how many are missing. It MUST NOT change the page's own layout.

#### Scenario: Collapsed
- **WHEN** the user opens a page that has 5 highlights, 2 of them missing
- **THEN** the collapsed panel shows both numbers once the system has finished looking

#### Scenario: No highlights
- **WHEN** the user opens a page without highlights
- **THEN** no panel is shown, and it appears when the user makes the first highlight

#### Scenario: Removed by the page
- **WHEN** the page's own scripts remove the panel while the system is looking for highlights
- **THEN** the panel comes back

#### Scenario: Jump
- **WHEN** the user chooses a drawn highlight in the panel
- **THEN** the page scrolls to it

#### Scenario: By keyboard
- **WHEN** the user presses the panel's shortcut
- **THEN** the panel opens with the focus in it, and Escape collapses it and returns the focus to where it was

### Requirement: Account for highlights that are not drawn
The panel SHALL say for each highlight whether it is missing from the page, on text that has changed, or fits more than one place. The user SHALL be able to keep or remove a missing one. All highlights SHALL stay readable in the library.

#### Scenario: Missing highlight
- **WHEN** the page no longer holds a highlight's text and the user opens the panel
- **THEN** the highlight is listed as missing, with its text and note

#### Scenario: Kept
- **WHEN** the user leaves a missing highlight in the list
- **THEN** it stays in the library, and is drawn again if its text returns to the page

#### Scenario: Still looking
- **WHEN** the user opens the panel while the page is still loading text
- **THEN** highlights not found yet are shown as being looked for, not as missing

### Requirement: Remove a highlight
The user SHALL be able to remove a highlight from the page, by clicking it, and from the list in the panel. The system SHALL ask first. The page itself SHALL stay in the library.

#### Scenario: Remove from the page
- **WHEN** the user clicks a drawn highlight, chooses Remove, and confirms
- **THEN** it is no longer drawn and no longer in the library

#### Scenario: Remove a missing one by keyboard
- **WHEN** the user removes a missing highlight in the panel, using only the keyboard
- **THEN** it leaves the list and the library

#### Scenario: Highlighted link
- **WHEN** the user clicks a link whose text is highlighted
- **THEN** the link works as usual

### Requirement: Remember where imported highlights belong
When a highlight that was imported without a position is found on its page as the same text, in one place only, the system SHALL store its position and the text around it. It MUST NOT change the highlight's text, note, or dates, or a position that is already stored.

#### Scenario: Text is repeated later
- **WHEN** an imported highlight has been drawn once, and a second copy of its text is later added elsewhere on the page
- **THEN** the original place is still drawn as a highlight

#### Scenario: Approximate match
- **WHEN** an imported highlight is drawn on text that has changed
- **THEN** no position is stored

### Requirement: Visits stay private
The system MUST NOT make network requests to find, draw, or store highlights, and MUST NOT let a page's scripts read the notes, tags, or other library contents.

#### Scenario: No network
- **WHEN** the user visits a page with highlights and adds another
- **THEN** the extension makes no network request

#### Scenario: Note in the panel
- **WHEN** the panel shows a highlight's note
- **THEN** the page's own scripts cannot find the note in the page

### Requirement: Pages stay responsive
On a page with 100,000 characters and 500 highlights, half of them missing, looking for highlights MUST NOT stop the page from responding for more than 100 milliseconds.

#### Scenario: Many highlights
- **WHEN** such a page is opened on the development computer
- **THEN** the limit is met, and highlights with unchanged text are drawn within 2 seconds of the text being there
