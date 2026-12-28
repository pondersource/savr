import js from '@eslint/js'
import tseslint from 'typescript-eslint'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'

export default tseslint.config(
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['**/*.{ts,tsx}'],
    plugins: {
      'react-hooks': reactHooks,
      'react-refresh': reactRefresh,
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
      'react-refresh/only-export-components': [
        'warn',
        { allowConstantExport: true },
      ],
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
    },
  },
  {
    // The Cloudflare workers are deployed as-is (no build step) and run on
    // the Workers runtime, so they need the platform globals declared.
    files: ['infra/cors-worker/**/*.{js,mjs}', 'infra/cors-stats/**/*.{js,mjs}'],
    languageOptions: {
      globals: {
        fetch: 'readonly',
        Headers: 'readonly',
        Request: 'readonly',
        Response: 'readonly',
        URL: 'readonly',
        URLSearchParams: 'readonly',
        TextEncoder: 'readonly',
        crypto: 'readonly',
        caches: 'readonly',
        console: 'readonly',
      },
    },
  },
  {
    files: ['atomic/**/*.js'],
    languageOptions: {
      globals: { document: 'readonly', window: 'readonly', URL: 'readonly' },
    },
  },
  {
    files: ['tests/atomic/**/*.cjs'],
    languageOptions: {
      globals: { require: 'readonly', Buffer: 'readonly', global: 'readonly' },
    },
    rules: { '@typescript-eslint/no-require-imports': 'off' },
  },
  {
    files: ['tests/acceptance/**/*.cjs'],
    languageOptions: {
      globals: { require: 'readonly', module: 'readonly', process: 'readonly', Buffer: 'readonly', URL: 'readonly', __dirname: 'readonly' },
    },
    rules: { '@typescript-eslint/no-require-imports': 'off' },
  },
  {
    ignores: [
      'tests/acceptance/rs-stub/**',
      'dist/**',
      'node_modules/**',
      'lib/**',
      'storybook-static/**',
      'src/routeTree.gen.ts',
      '.nitro/**',
      '.output/**',
      '.tanstack/**',
      'test-server/**',
      'coverage/**',
      'bookmarklet/**',
      'browser-extension/**',
      'extension2/**',
      'public/**/*.js',
      '*.js',
      '*.cjs',
      'scripts/**',
      'infra/**',
    ],
  }
)
