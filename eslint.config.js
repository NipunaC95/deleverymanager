import js from '@eslint/js';
import globals from 'globals';
import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';

const tsUnusedVars = [
  'error',
  {
    argsIgnorePattern: '^_',
    varsIgnorePattern: '^_',
    caughtErrorsIgnorePattern: '^_',
  },
];

export default tseslint.config(
  {
    ignores: [
      '**/node_modules/**',
      '**/dist/**',
      '**/cdk.out/**',
      '**/coverage/**',
      'frontend/dist/**',
      'infra/cdk.out/**',
      'lambda-layer/**',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,

  // Frontend (browser + React)
  {
    files: ['frontend/**/*.{ts,tsx}'],
    languageOptions: {
      globals: { ...globals.browser },
      parserOptions: { ecmaFeatures: { jsx: true } },
    },
    plugins: {
      'react-hooks': reactHooks,
      'react-refresh': reactRefresh,
    },
    rules: {
      // Classic recommended set (exhaustive-deps etc.). The 'recommended-latest'
      // set adds React Compiler rules (e.g. set-state-in-effect) targeting
      // compiler-based codebases, which this app is not.
      ...reactHooks.configs.recommended.rules,
      // Data fetching on mount via effects is this app's pattern (no React
      // Compiler / data-router); keep exhaustive-deps but allow the pattern.
      'react-hooks/set-state-in-effect': 'off',
      'react-refresh/only-export-components': ['warn', { allowConstantExport: true }],
      '@typescript-eslint/no-unused-vars': tsUnusedVars,
    },
  },

  // shadcn/ui primitives intentionally export variants/helpers alongside
  // components; ThemeProvider intentionally co-exports the useTheme hook.
  {
    files: ['frontend/src/components/ui/**/*.{ts,tsx}', 'frontend/src/components/ThemeProvider.tsx'],
    rules: { 'react-refresh/only-export-components': 'off' },
  },

  // Node targets: Lambdas, CDK infra, scripts, Vite config
  {
    files: [
      'lambda/**/*.{ts,tsx}',
      'infra/**/*.{ts,tsx}',
      'scripts/**/*.{ts,tsx}',
      'frontend/vite.config.ts',
      'shared/**/*.{ts,tsx}',
    ],
    languageOptions: { globals: { ...globals.node } },
    rules: {
      '@typescript-eslint/no-unused-vars': tsUnusedVars,
    },
  },

  // Lambda code: enforce readable vertical spacing between statement groups
  // (auto-fixable with `npm run lint:fix`). Prettier preserves these blank
  // lines; ESLint inserts them where missing.
  {
    files: ['lambda/**/*.{ts,tsx}'],
    rules: {
      'padding-line-between-statements': [
        'error',
        { blankLine: 'always', prev: '*', next: 'function' },
        { blankLine: 'always', prev: 'function', next: '*' },
        { blankLine: 'always', prev: 'block-like', next: '*' },
        { blankLine: 'always', prev: '*', next: 'block-like' },
        { blankLine: 'always', prev: 'if', next: '*' },
        { blankLine: 'always', prev: '*', next: 'if' },
        { blankLine: 'always', prev: '*', next: 'return' },
        { blankLine: 'always', prev: 'export', next: '*' },
        { blankLine: 'always', prev: ['const', 'let', 'var'], next: 'expression' },
        { blankLine: 'always', prev: 'expression', next: ['const', 'let', 'var'] },
      ],
    },
  },

  // Plain JS files (e.g. Cognito PreSignUp trigger)
  {
    files: ['**/*.mjs', '**/*.js'],
    languageOptions: { globals: { ...globals.node } },
  },
);
