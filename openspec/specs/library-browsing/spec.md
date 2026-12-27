# library-browsing Specification

## Purpose

Lets the user find anything they have saved and keep it organized, at the size of a library built over many years.

## Requirements

### Requirement: Browse the library
The system SHALL provide a library page listing saved items newest first, with views for the inbox, everything, and each collection.

#### Scenario: Open a view
- **WHEN** the user chooses the inbox
- **THEN** only inbox items are listed, with their count

### Requirement: Search
The system SHALL search titles, URLs, descriptions, tags, authors, publication names, highlights, and notes. An item SHALL match when every word typed appears somewhere in it, ignoring letter case.

#### Scenario: Match in a highlight
- **WHEN** the user searches for a word that appears only in an imported highlight
- **THEN** the item is listed and the matching highlight is shown

#### Scenario: Match an author
- **WHEN** the user searches for the name of an item's author
- **THEN** the item is listed

#### Scenario: Several words
- **WHEN** the user types two words
- **THEN** only items containing both are listed

#### Scenario: Nothing found
- **WHEN** no item matches
- **THEN** the page says so and offers to clear the search and filters

### Requirement: Filter
The system SHALL let the user narrow any view by one or more tags, by inbox or read, and by items with highlights, combined with search.

#### Scenario: Tag filter
- **WHEN** the user filters by a tag
- **THEN** only items with that tag are listed, and the tag list shows how many items use each tag

### Requirement: Responsive at full size
With 60,000 items and 250,000 highlights, the library page SHALL show its first items within 2 seconds of opening, and search results SHALL update within 200 milliseconds of a keystroke. Both limits SHALL also hold while a backup is being made.

#### Scenario: Large library
- **WHEN** a library of that size is opened and searched on the development computer
- **THEN** both limits are met

#### Scenario: Backup due at startup
- **WHEN** the browser starts with a backup due, and the user opens the library at once
- **THEN** both limits are met

### Requirement: Item details
The system SHALL show all details of a selected item, including its highlights and notes, and let the user edit, open, or delete it.

#### Scenario: View highlights
- **WHEN** the user selects an item with highlights
- **THEN** each highlight is shown with its color, note, date, and any collections of its own

#### Scenario: View publication details
- **WHEN** the user selects an item that has authors, a publication, a published date, or an accessed date
- **THEN** those that it has are shown

#### Scenario: Preview image link
- **WHEN** the user selects an item that has a preview image link
- **THEN** no request is made to that address

#### Scenario: Highlights without dates
- **WHEN** the user selects an item whose highlights have no dates
- **THEN** they are listed in the order they had in the imported file

### Requirement: Redrawing does not interrupt the user
When the user's own action on the library page replaces the control that has the keyboard focus, the system SHALL move the focus to a related control. When another page is saved elsewhere, the system SHALL keep the focus, any open question, and any text being typed.

#### Scenario: Mark as read by keyboard
- **WHEN** the user marks an item as read using the keyboard
- **THEN** the focus is on the button that returns it to the inbox

#### Scenario: Page saved elsewhere
- **WHEN** a page is saved from another tab while the user types a new collection's name
- **THEN** the typed text is still there

#### Scenario: Page saved elsewhere while a question is open
- **WHEN** the user is asked whether to delete a page, and another page is saved from another tab
- **THEN** the question is still open, with the focus where it was

### Requirement: Edits are not lost by choosing another item
When the user chooses another item while an edit form has unsaved changes, the system SHALL ask before discarding them. A form without changes SHALL close without a question.

#### Scenario: Keep editing
- **WHEN** the user chooses another item with unsaved changes, and then chooses to keep editing
- **THEN** the form is still open with what was typed, and the edited item is still the selected one

#### Scenario: Discard
- **WHEN** the user chooses to discard the changes
- **THEN** the other item is shown and the edited one is unchanged

#### Scenario: Save in progress
- **WHEN** the user chooses another item while the form is being saved
- **THEN** the form stays open, says that it is still being saved, and does not offer to discard the changes

### Requirement: Collections
The user SHALL be able to create, rename, and delete collections and place an item in any number of them. Deleting a collection MUST NOT delete its items.

#### Scenario: Delete a collection
- **WHEN** the user deletes a collection that has items
- **THEN** the collection is gone and its items remain in the library

### Requirement: Nested collections
The user SHALL be able to place a collection inside another and move it back to the top level. The collection list SHALL show the nesting, visually and to screen readers. A collection's view SHALL list its own items, those of the collections inside it, and items with a highlight in any of them, each once, and its count SHALL match. The system MUST NOT allow a collection inside itself or inside one that it contains.

#### Scenario: Open a parent collection
- **WHEN** the user opens a collection that has no items of its own but contains one that has
- **THEN** the items of the inner collection are listed

#### Scenario: Item in both
- **WHEN** an item is in a collection and also in one inside it
- **THEN** the outer collection lists and counts it once

#### Scenario: Move with the keyboard
- **WHEN** the user moves a collection inside another using only the keyboard
- **THEN** the list shows it there, and the choices offered did not include itself or any collection it contains

#### Scenario: Delete a parent collection
- **WHEN** the user deletes a collection that contains others
- **THEN** those move up one level and keep their items
