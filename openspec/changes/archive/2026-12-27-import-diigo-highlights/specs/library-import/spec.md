# Spec Delta

## ADDED Requirements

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

## MODIFIED Requirements

### Requirement: Supported files
The system SHALL import bookmark files in the standard HTML format, as written by Diigo and by browsers, the `library.json` file extracted from Memex 1, and the file that the Diigo script writes.

#### Scenario: Unsupported file
- **WHEN** the user chooses any other file
- **THEN** the system says which files it accepts and changes nothing

#### Scenario: Unknown attributes
- **WHEN** a bookmark file has attributes in double quotes that the system does not know
- **THEN** they are ignored, and the address, tags, and other known values are read without them

### Requirement: Imports skip the inbox
Imported items SHALL be marked as read and MUST NOT enter the inbox, and an existing item's inbox state MUST NOT change. The exception is a page that the file marks for the inbox: it SHALL be put in the inbox, whether it is new or already in the library. The preview SHALL say how many pages will be put there.

#### Scenario: Large import
- **WHEN** thousands of bookmarks without an inbox mark are imported
- **THEN** the inbox count is unchanged

#### Scenario: Marked as read later in Diigo
- **WHEN** a Diigo file marks a page for the inbox, and the library has that page as read
- **THEN** the preview counts it, and the import puts it in the inbox
