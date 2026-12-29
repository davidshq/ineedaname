# library-backup Specification

## Purpose

Protects the library by putting complete copies in ordinary files that the user can keep in cloud storage, and by making those copies restorable.

## Requirements

### Requirement: Complete backup file
The system SHALL write the whole library, including highlights, notes, collections, deletion records, and settings, to one compressed file named with its date and time.

#### Scenario: Round trip
- **WHEN** a backup is restored into an empty library
- **THEN** the restored library is identical to the original

### Requirement: Back up now
The user SHALL be able to create a backup at any time from the library and settings pages.

#### Scenario: Manual backup
- **WHEN** the user chooses Back up now
- **THEN** a backup file is saved to the backup folder and the time of the last backup is updated

#### Scenario: Manual backup is interrupted
- **WHEN** the browser stops the background worker before a manual backup is finished
- **THEN** the page says that the backup didn't work and offers to try again

### Requirement: Automatic backup
When automatic backup is on, the system SHALL create a backup once a day if the library has changed since the last one, and catch up when the browser next starts. It SHALL be on by default.

#### Scenario: Changes made
- **WHEN** the library changed and a day has passed
- **THEN** a backup is created without the user acting

#### Scenario: No changes
- **WHEN** nothing has changed since the last backup
- **THEN** no backup is created

#### Scenario: Browser was closed
- **WHEN** the browser starts after a backup was due
- **THEN** the backup is created shortly after

#### Scenario: Clock was wrong at the last backup
- **WHEN** the library changed and the last backup is dated in the future
- **THEN** a backup is created without waiting for that date

#### Scenario: File saved in the wrong folder
- **WHEN** a backup is saved whole, but outside the backup folder
- **THEN** the failure is shown, the file is left alone, and the next automatic attempt is a day later

#### Scenario: Any other failure
- **WHEN** an automatic backup fails without leaving a whole file
- **THEN** it is tried again at the next hourly check

### Requirement: Predictable location
Backups SHALL be saved in one named folder inside the browser's download folder, so that a cloud storage tool can be pointed at it.

#### Scenario: Several backups
- **WHEN** more than one backup exists
- **THEN** all of them are in that folder

### Requirement: Limited number of automatic backups
The system SHALL keep the 14 most recent automatic backups. It MUST NOT delete an older one until a newer one is safely written, and MUST NOT delete manual backups.

#### Scenario: Fifteenth backup
- **WHEN** a fifteenth automatic backup is written
- **THEN** the oldest automatic backup is deleted

#### Scenario: Backup fails
- **WHEN** writing a new backup fails
- **THEN** no existing backup is deleted

### Requirement: Backup status
The system SHALL show when the last successful backup was made. It SHALL warn on the library page when the latest attempt failed, or when there are changes and no successful backup for 3 days.

#### Scenario: Failure
- **WHEN** an automatic backup fails
- **THEN** the library page shows a warning with the reason and a way to try again

### Requirement: Check before restore
The system SHALL check that a chosen backup is complete and undamaged, and show its date and item counts, before changing anything.

#### Scenario: Damaged file
- **WHEN** the file is cut short or altered
- **THEN** the system refuses it, explains why, and leaves the library unchanged

#### Scenario: Newer version
- **WHEN** the backup was made by a newer version of the extension
- **THEN** the system says to update the extension and leaves the library unchanged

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

### Requirement: Portable bookmark export
The system SHALL export saved pages in the standard bookmark HTML format with titles, addresses, dates, tags, and descriptions, and say that collections, highlights and notes are not included.

#### Scenario: Use elsewhere
- **WHEN** the exported file is imported into a browser
- **THEN** the saved pages appear as bookmarks

### Requirement: Older backups stay usable
The system SHALL restore backups made by earlier versions of the extension, leaving details that they do not hold empty.

#### Scenario: Backup from before nested collections
- **WHEN** a backup made before nesting and publication details existed is restored
- **THEN** all of its pages, highlights, and collections are restored, with every collection at the top level

#### Scenario: Backup from before blocked sites
- **WHEN** a backup made before sites could be turned off is restored
- **THEN** it is not called damaged, its other settings are restored, and no site is turned off

### Requirement: Backups do not get in the way
Making a backup of 60,000 items and 250,000 highlights MUST NOT stop an open extension page from responding for more than 100 milliseconds.

#### Scenario: Search during a backup
- **WHEN** the user searches while a backup is being made
- **THEN** results appear within the usual limit

#### Scenario: Library changes during a backup
- **WHEN** a page is saved while a backup is being made
- **THEN** the finished backup holds the library as of one moment, with or without that page
