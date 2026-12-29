import { defineConfig } from 'wxt';

export default defineConfig({
  manifest: {
    name: 'ineedaname',
    description: 'Save pages, find them again, and keep your library backed up.',
    // Public key only. It fixes the extension ID, and Chrome ties the library to
    // that ID, so changing or removing this line leaves an existing library behind.
    key: 'MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAxdt720YQTa/DJSKzOQL+js1j8rtHwoDL/+ROLrlUKuX/TxI66CXaF+/d7IC+bbE/fC4tU4dLgJpRaUPVyQq3bAEw2sAZMHCEbqQ6k9RPfQ5BanUWYyKjDgIYXzG+RtHvvaux2hQKGRfHgx2lUZTu3doyTXGcwy9ailcr6sVm55rZaJmBAl1/x2FqXQP73nSk0QK5LhTiMNypzw4jX1rFa0ArDAOmg7zVd3O/2aik0DOJayM3avTJKgxoZSTKQq0SmF2xVwnVdgIcGFsxOr7IbZAtAYCEF/bxcTA3Z7Kv5PbbdYw6xgVNOAB1p4h2iI3wWALcwGNjia+O6jB/oX1RxwIDAQAB',
    // webNavigation tells which address a redirect came from. Chrome gives it the same warning as tabs.
    permissions: ['tabs', 'webNavigation', 'unlimitedStorage', 'alarms', 'downloads', 'offscreen'],
    commands: {
      'highlight-selection': { suggested_key: { default: 'Alt+H' }, description: 'Highlight the selected text' },
      'open-panel': { suggested_key: { default: 'Alt+Shift+H' }, description: 'Open the list of highlights on this page' },
    },
    // The outline, so a tab never looks saved before it has been checked.
    action: { default_icon: { 16: 'icon/unsaved-16.png', 32: 'icon/unsaved-32.png', 48: 'icon/unsaved-48.png' } },
    minimum_chrome_version: '120',
  },
});
