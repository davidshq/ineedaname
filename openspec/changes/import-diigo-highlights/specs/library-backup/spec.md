# Spec Delta

## ADDED Requirements

### Requirement: Backups do not get in the way
Making a backup of 60,000 items and 250,000 highlights MUST NOT stop an open extension page from responding for more than 100 milliseconds.

#### Scenario: Search during a backup
- **WHEN** the user searches while a backup is being made
- **THEN** results appear within the usual limit

#### Scenario: Library changes during a backup
- **WHEN** a page is saved while a backup is being made
- **THEN** the finished backup holds the library as of one moment, with or without that page

## MODIFIED Requirements

### Requirement: Restore
Restoring SHALL replace the library after the user confirms. If the library is not empty, the system MUST back it up first, and MUST stop if that backup fails. A failed restore SHALL leave the library as it was.

#### Scenario: Restore over existing items
- **WHEN** the user confirms a restore over a library with items
- **THEN** the current library is backed up and then replaced

#### Scenario: Library changed meanwhile
- **WHEN** the library changes after the user chose a backup and before it is restored
- **THEN** nothing is replaced, and the user is asked to choose the file again

#### Scenario: Failure partway
- **WHEN** the restore cannot finish
- **THEN** the previous library is still in place

#### Scenario: Clock was wrong when the backup was made
- **WHEN** the computer's clock was years ahead when some items were saved, and has been corrected since
- **THEN** the backup is restored, and later changes count as newer than everything in it
