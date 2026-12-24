# Spec Delta

## MODIFIED Requirements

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
