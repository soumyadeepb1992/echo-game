import js from '@eslint/js';
import prettier from 'eslint-config-prettier';
import { defineConfig, globalIgnores } from 'eslint/config';
import tseslint from 'typescript-eslint';

export default defineConfig(
  globalIgnores(['dist/', 'coverage/', 'android/', 'node_modules/']),
  js.configs.recommended,
  {
    // Node scripts (capture.mjs and audio-levels.mjs also run code inside the page).
    files: ['scripts/**/*.mjs'],
    languageOptions: {
      globals: {
        process: 'readonly',
        console: 'readonly',
        window: 'readonly',
        OfflineAudioContext: 'readonly',
      },
    },
  },
  {
    files: ['**/*.ts'],
    extends: [tseslint.configs.recommendedTypeChecked],
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      '@typescript-eslint/consistent-type-imports': 'error',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
    },
  },
  {
    // The simulation must stay pure, deterministic TypeScript (spec section 12).
    files: ['src/sim/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            { group: ['phaser', 'phaser/*'], message: 'src/sim must not import Phaser.' },
            {
              group: ['@capacitor/*', '@capacitor-community/*'],
              message: 'src/sim must not use native plugins.',
            },
            {
              group: ['**/game/**', '**/ui/**', '**/services/**'],
              message: 'src/sim must not depend on rendering, UI or services.',
            },
          ],
        },
      ],
      'no-restricted-properties': [
        'error',
        { object: 'Math', property: 'random', message: 'Use the seeded Rng (src/sim/rng.ts).' },
        {
          object: 'Date',
          property: 'now',
          message: 'Use the simulation tick, not wall-clock time.',
        },
        {
          object: 'performance',
          property: 'now',
          message: 'Use the simulation tick, not wall-clock time.',
        },
      ],
      'no-restricted-globals': [
        'error',
        'window',
        'document',
        'navigator',
        'localStorage',
        'setTimeout',
        'setInterval',
        'requestAnimationFrame',
      ],
    },
  },
  prettier,
);
