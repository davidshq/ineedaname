# site-blocking Specification

## Purpose

Lets the user keep the extension's features off sites where they are unwanted, such as mail, banking, and web apps.

## Requirements

### Requirement: Turn a site off
The user SHALL be able to turn highlighting off and on again for the current site from the popup. While it is off, the system MUST NOT read the text of that site's pages, draw highlights, show the panel, or offer to make highlights. Saving from the popup SHALL still work.

#### Scenario: Turn off
- **WHEN** the user turns highlighting off for a site that has highlights drawn
- **THEN** they and the panel disappear at once from every open tab of that site, and selecting text offers nothing

#### Scenario: Turn on again
- **WHEN** the user turns it on again
- **THEN** the page's highlights are drawn without a reload

#### Scenario: Off because of the site above it
- **WHEN** `example.com` is turned off and the user opens the popup on `mail.example.com`
- **THEN** the switch names `example.com`, and turns that site on and off again

#### Scenario: Highlights are kept
- **WHEN** a site is turned off
- **THEN** its highlights stay in the library

#### Scenario: Shortcut on a blocked site
- **WHEN** the user presses the highlight shortcut on a site that is turned off
- **THEN** nothing is stored

### Requirement: What a site covers
Turning off a site SHALL cover its host name and every name below it, with or without `www.`, and no others.

#### Scenario: Name below it
- **WHEN** `example.com` is turned off
- **THEN** `mail.example.com` is off too

#### Scenario: Similar name
- **WHEN** `example.com` is turned off
- **THEN** `notexample.com` is still on

### Requirement: Manage blocked sites
The settings page SHALL list the sites that are turned off, and let the user add and remove them by keyboard. It SHALL refuse an entry that is not a site name or web address, and say why.

#### Scenario: Paste an address
- **WHEN** the user adds `https://www.example.com/account?id=1`
- **THEN** `example.com` is listed

#### Scenario: Invalid entry
- **WHEN** the user adds text that is not a site
- **THEN** the page says so and the list is unchanged
