# saved-indicator Specification

## Purpose

Tells the user at a glance whether the page in front of them is already in the library.

## Requirements

### Requirement: Saved state on the icon
The toolbar icon SHALL show for each tab whether its page is saved, using more than color alone, and SHALL stay correct after navigation, tab switches, in-page address changes, and browser restart.

#### Scenario: Visit a saved page
- **WHEN** the user opens a page that is in the library
- **THEN** the icon shows the saved state without the popup being opened

#### Scenario: In-page navigation
- **WHEN** a site changes its address without reloading
- **THEN** the icon matches the new address

#### Scenario: Change in the library
- **WHEN** a page is saved, deleted, imported, or restored
- **THEN** icons on open tabs are updated

### Requirement: Lookups stay local
The system MUST determine the saved state without sending the visited address anywhere.

#### Scenario: No network
- **WHEN** the user visits any page
- **THEN** the extension makes no network request
