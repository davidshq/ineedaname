# Spec Delta

## ADDED Requirements

### Requirement: Removed highlights stay removed
An import from any file MUST leave out highlights that the user removed one by one from a page that is still in the library. The preview and the final summary SHALL say how many. Highlights that were deleted together with their page SHALL be added again once the user has saved that page again.

#### Scenario: Removed highlight
- **WHEN** the user removes an imported highlight and imports the same file again
- **THEN** the highlight stays removed, and the preview counts it as left out

#### Scenario: Page deleted and saved again
- **WHEN** the user deletes a page with imported highlights, saves it again, and imports the same file
- **THEN** its highlights are added again
