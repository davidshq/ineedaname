# Spec Delta

## ADDED Requirements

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
