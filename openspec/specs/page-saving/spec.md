# page-saving Specification

## Purpose

Lets the user save the page they are on, change what was saved, and use the inbox as a reading queue.

## Requirements

### Requirement: Save the current page
The system SHALL let the user save the current page from the toolbar popup with an editable title, URL, description, tags, collections, and private flag. Title and URL SHALL be filled in from the tab, and private SHALL be on by default.

#### Scenario: Save
- **WHEN** the user opens the popup on an unsaved page and saves
- **THEN** the page is in the library with the entered details and the date it was saved

#### Scenario: Page that cannot be saved
- **WHEN** the user opens the popup on a browser page
- **THEN** the popup says the page cannot be saved and offers no save action

#### Scenario: Refused save with a new collection
- **WHEN** the user names a new collection and the save is refused
- **THEN** that collection is not created

### Requirement: Edited address
The system SHALL save under the address in the URL field. If that address is already saved, the system MUST NOT create a second item or overwrite the first without telling the user.

#### Scenario: Address belongs to another item
- **WHEN** the user changes the URL to one that is already saved and saves
- **THEN** the popup says so and offers to open the existing item

### Requirement: Edit a saved page
The system SHALL show the saved details, instead of a new form, when the current page is already saved, and let the user change or delete them.

#### Scenario: Reopen
- **WHEN** the user opens the popup on a saved page
- **THEN** it shows the saved details and the date saved

#### Scenario: Changed elsewhere meanwhile
- **WHEN** other details of the page change while its edit form is open, and the user then saves the form
- **THEN** only the details that the user changed in the form are saved, and the other changes are kept

#### Scenario: Collection renamed or deleted meanwhile
- **WHEN** a collection of the page is renamed or deleted while the edit form is open, and the user then saves other collections in the form
- **THEN** the page is in the renamed collection under its new name, and a deleted collection does not come back

#### Scenario: Delete
- **WHEN** the user deletes the page and confirms
- **THEN** the page leaves the library

### Requirement: Tag suggestions
The system SHALL suggest existing tags while the user types a tag, most used first.

#### Scenario: Matching tags
- **WHEN** the user types the start of an existing tag
- **THEN** matching tags are offered and can be chosen from the keyboard

### Requirement: Inbox
Every newly saved page SHALL enter the inbox. The user SHALL be able to mark a page as read and return it to the inbox.

#### Scenario: New save
- **WHEN** the user saves a page
- **THEN** it appears in the inbox

#### Scenario: Mark as read
- **WHEN** the user marks an inbox item as read
- **THEN** it leaves the inbox and stays in the library

### Requirement: Save and close tab
The system SHALL offer one action that saves the page and then closes its tab. The tab MUST stay open if the save fails.

#### Scenario: Success
- **WHEN** the user chooses Save and close tab
- **THEN** the page is saved to the inbox and the tab closes

#### Scenario: Failure
- **WHEN** the save cannot be stored
- **THEN** the tab stays open and the popup explains the failure
