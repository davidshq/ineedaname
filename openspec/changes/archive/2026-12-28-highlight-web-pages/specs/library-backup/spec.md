# Spec Delta

## MODIFIED Requirements

### Requirement: Older backups stay usable
The system SHALL restore backups made by earlier versions of the extension, leaving details that they do not hold empty.

#### Scenario: Backup from before nested collections
- **WHEN** a backup made before nesting and publication details existed is restored
- **THEN** all of its pages, highlights, and collections are restored, with every collection at the top level

#### Scenario: Backup from before blocked sites
- **WHEN** a backup made before sites could be turned off is restored
- **THEN** it is not called damaged, its other settings are restored, and no site is turned off
