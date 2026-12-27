import js from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['.output/**', '.wxt/**', 'node_modules/**', 'test-results/**', 'playwright-report/**'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    rules: {
      '@typescript-eslint/no-non-null-assertion': 'error',
      // Titles, notes and highlights come from web pages. Show them with textContent only.
      'no-restricted-properties': [
        'error',
        ...['innerHTML', 'outerHTML', 'insertAdjacentHTML'].map((property) => ({ property, message: 'Use textContent.' })),
      ],
    },
  },
  // Began as copies from Seen, which allows these.
  { files: ['src/url/normalize*.ts', 'src/store/hlc*.ts'], rules: { '@typescript-eslint/no-non-null-assertion': 'off' } },
);
