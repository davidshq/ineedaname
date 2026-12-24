# url-matching Specification

## Purpose

Defines how a page address is reduced to a stable identity, so saving, the toolbar icon, and imports all agree on whether two addresses are the same page.

## Requirements

### Requirement: Page identity
The system SHALL treat two addresses as the same page when they differ only by `http` or `https`, a leading `www.`, host letter case, default port, trailing slash, query parameter order, known tracking parameters, or a plain anchor.

#### Scenario: Trivial differences
- **WHEN** `http://www.example.com/a/?utm_source=x#top` and `https://example.com/a` are compared
- **THEN** they are the same page

#### Scenario: Meaningful query
- **WHEN** `https://example.com/a?id=7` and `https://example.com/a?id=8` are compared
- **THEN** they are different pages

#### Scenario: Route in the fragment
- **WHEN** `https://example.com/#/inbox` and `https://example.com/#/settings` are compared
- **THEN** they are different pages

### Requirement: Addresses that cannot be saved
The system SHALL accept only `http` and `https` addresses and MUST identify every other address as one that cannot be saved.

#### Scenario: Browser page
- **WHEN** the address is `chrome://settings`
- **THEN** it is identified as one that cannot be saved
