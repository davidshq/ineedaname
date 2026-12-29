# library-import Specification

## Purpose

Brings existing bookmarks and highlights into the library so that nothing is duplicated and nothing is dropped without the user being told.

## Requirements

### Requirement: Supported files
The system SHALL import bookmark files in the standard HTML format, as written by Diigo and by browsers, the `library.json` file extracted from Memex 1, and the file that the Diigo script writes.

#### Scenario: Unsupported file
- **WHEN** the user chooses any other file
- **THEN** the system says which files it accepts and changes nothing

#### Scenario: Unknown attributes
- **WHEN** a bookmark file has attributes in double quotes that the system does not know
- **THEN** they are ignored, and the address, tags, and other known values are read without them

### Requirement: Preview before import
The system SHALL show, before anything changes, how many items are new, how many match saved pages, how many highlights will be added, and how many entries cannot be imported and why. It SHALL also name each kind of information in a Memex file that will not be imported, with the number of pages or highlights that have it.

#### Scenario: Cancel at the preview
- **WHEN** the user cancels
- **THEN** the library is unchanged

#### Scenario: Information that is left out
- **WHEN** a Memex file holds page text, or a field the importer does not know
- **THEN** the preview names it and says how many pages or highlights have it

### Requirement: Keep details from bookmark files
The system SHALL keep each bookmark's title, address, description, tags, date, and private flag where present. The Diigo placeholder tag `no_tag` MUST NOT be imported. Browser folders SHALL become collections.

#### Scenario: Diigo entry
- **WHEN** a Diigo entry has tags and an added date
- **THEN** the item has those tags and that saved date

#### Scenario: Placeholder
- **WHEN** an entry has only the tag `no_tag`
- **THEN** the item has no tags

### Requirement: Keep details from Memex 1
The system SHALL import each page with its dates, tags, and Spaces as collections, and each highlight with its text, note, color, dates, and the position data needed to draw it on the page later.

#### Scenario: Highlights
- **WHEN** a Memex page with highlights is imported
- **THEN** all of its highlights and notes are attached to the item

### Requirement: Keep publication details from Memex 1
The system SHALL import each page's authors in their original order, publication name, published date, accessed date, and preview image link where present. A preview image link that is not an http or https address MUST NOT be imported.

#### Scenario: Page with publication details
- **WHEN** a Memex page has two authors, a publication name, and a published date
- **THEN** the item has all of them, with the authors in the same order

### Requirement: Keep how Memex 1 collections were organized
The system SHALL import the nesting of collections, the date each page was added to a collection, and the collections of each single highlight.

#### Scenario: Nested collection
- **WHEN** the file has a collection inside another
- **THEN** it is inside that collection in the library

#### Scenario: Parent already chosen
- **WHEN** an imported collection already exists inside a different collection
- **THEN** it stays where it is

#### Scenario: Highlight in a collection
- **WHEN** a highlight is in a collection that its page is not in
- **THEN** the highlight is in that collection, and the page itself is not added to it

### Requirement: Fill in details left out by an earlier import
Importing a file that has more details than an earlier import SHALL add them to the pages, highlights, and collections already in the library, without duplicating any and without replacing existing values.

#### Scenario: Corrected file
- **WHEN** a Memex library was imported without authors, and a file with authors is imported
- **THEN** the existing items gain the authors, and the numbers of items and highlights do not change

### Requirement: Imports skip the inbox
Imported items SHALL be marked as read and MUST NOT enter the inbox, and an existing item's inbox state MUST NOT change. The exception is a page that the file marks for the inbox: it SHALL be put in the inbox, whether it is new or already in the library. The preview SHALL say how many pages will be put there.

#### Scenario: Large import
- **WHEN** thousands of bookmarks without an inbox mark are imported
- **THEN** the inbox count is unchanged

#### Scenario: Marked as read later in Diigo
- **WHEN** a Diigo file marks a page for the inbox, and the library has that page as read
- **THEN** the preview counts it, and the import puts it in the inbox

### Requirement: Combine with saved pages
When an entry matches a saved page, the system SHALL combine tags and collections, keep the earliest saved date, fill in empty fields, and keep existing title and description. If either side is private, the item SHALL be private.

#### Scenario: Same page in two sources
- **WHEN** a page in the library is also in the file with other tags
- **THEN** one item remains with the tags of both

#### Scenario: Repeat import
- **WHEN** the same file is imported twice
- **THEN** the second import adds and changes nothing

### Requirement: All or nothing
An import SHALL either complete or leave the library as it was, and SHALL finish with a count of what was added, combined, and skipped.

#### Scenario: Interrupted
- **WHEN** the page is closed during an import
- **THEN** the library is as it was before the import started

### Requirement: Diigo highlights
The system SHALL import a file of Diigo highlights, attaching each highlight, with its comments as its note, to its page. Markup SHALL be shown and searched as plain text, with the original kept. The system MUST NOT invent dates, colors, or positions that the file does not have.

#### Scenario: Page already saved
- **WHEN** the file has highlights for a page in the library
- **THEN** they are added to that item, its title does not change, and it keeps the earlier of the two saved dates

#### Scenario: Page not saved yet
- **WHEN** the file has a page that was never in the library
- **THEN** the page is added with its details and highlights

#### Scenario: No highlight date
- **WHEN** a highlight in the file has no date
- **THEN** the imported highlight has no date

### Requirement: Import a newer file
Importing a newer file from the same source SHALL add only the highlights and notes that are not in the library. It MUST NOT remove highlights that are missing from the newer file, or replace an existing note.

#### Scenario: Some new highlights
- **WHEN** a file has the highlights of an earlier import and three more
- **THEN** three highlights are added and the others do not change

#### Scenario: Comment added later
- **WHEN** a known highlight has no note, and the newer file has a comment for it
- **THEN** the highlight gains the note

#### Scenario: Highlight missing from the newer file
- **WHEN** a highlight in the library is not in the newer file
- **THEN** it stays in the library

### Requirement: Deleted and moved pages stay as the user left them
An import from any file MUST leave out pages that the user deleted from the library or moved to another address, together with their highlights. The preview and the final summary SHALL list them.

#### Scenario: Deleted page
- **WHEN** the user deleted an imported page and imports the same file again
- **THEN** the page stays deleted and is listed as left out

#### Scenario: Moved page
- **WHEN** the user changed a page's address and imports a file that has the old address
- **THEN** no second item is created, and the entry is listed as left out

### Requirement: Removed highlights stay removed
An import from any file MUST leave out highlights that the user removed one by one from a page that is still in the library. The preview and the final summary SHALL say how many. Highlights that were deleted together with their page SHALL be added again once the user has saved that page again.

#### Scenario: Removed highlight
- **WHEN** the user removes an imported highlight and imports the same file again
- **THEN** the highlight stays removed, and the preview counts it as left out

#### Scenario: Page deleted and saved again
- **WHEN** the user deletes a page with imported highlights, saves it again, and imports the same file
- **THEN** its highlights are added again
