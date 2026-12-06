import js from '@eslint/js';
import globals from 'globals';
import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';
import tseslint from 'typescript-eslint';

// Design rules enforced by tooling (see README): no raw colours in TSX, no physical Tailwind classes.
const COLOUR_LITERAL = String.raw`(#[0-9a-fA-F]{3,8}\b|\b(rgb|rgba|hsl|hsla|hwb|lab|lch|oklab|oklch)\()`;
const PHYSICAL_TW = String.raw`(^|[\s:!])-?(ml|mr|pl|pr|left|right|float-left|float-right|clear-left|clear-right|text-left|text-right|border-l|border-r|rounded-l|rounded-r|rounded-tl|rounded-tr|rounded-bl|rounded-br|scroll-ml|scroll-mr|scroll-pl|scroll-pr)(-|$)`;

const designRules = {
  'no-restricted-syntax': [
    'error',
    {
      selector: `Literal[value=/${COLOUR_LITERAL}/]`,
      message: 'Raw colour literal. Use a semantic token (Tailwind class like bg-surface, or var(--token)). Colours live in src/styles/tokens/.',
    },
    {
      selector: `TemplateElement[value.raw=/${COLOUR_LITERAL}/]`,
      message: 'Raw colour literal in template string. Use a semantic token.',
    },
    {
      selector: `Literal[value=/${PHYSICAL_TW}/]`,
      message: 'Physical Tailwind class (ml-, pr-, left-, text-left, rounded-l ...). Use logical ones: ms-/me-, ps-/pe-, start-/end-, text-start/text-end, rounded-s/rounded-e.',
    },
    {
      selector: `TemplateElement[value.raw=/${PHYSICAL_TW}/]`,
      message: 'Physical Tailwind class in template string. Use logical utilities (ms-, pe-, start-, text-start ...).',
    },
  ],
};

export default tseslint.config(
  { ignores: ['dist', 'node_modules', 'scripts/**'] },
  {
    files: ['**/*.{ts,tsx}'],
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    languageOptions: { ecmaVersion: 2023, globals: globals.browser },
    plugins: { 'react-hooks': reactHooks, 'react-refresh': reactRefresh },
    rules: {
      ...reactHooks.configs.recommended.rules,
      'react-refresh/only-export-components': ['warn', { allowConstantExport: true }],
      ...designRules,
    },
  },
  {
    // Tests may contain literal colour strings as fixtures.
    files: ['**/*.test.{ts,tsx}', 'src/test/**'],
    rules: { 'no-restricted-syntax': 'off' },
  },
  {
    // Phase 5 boundary (R7): the pure report library knows nothing about React, the API layer, screens or the fixtures.
    files: ['src/lib/report/**/*.ts'],
    ignores: ['**/*.test.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [{ name: 'react', message: 'src/lib/report is pure TypeScript: no React.' }, { name: 'zustand', message: 'src/lib/report is pure TypeScript: the store lives in src/data/report.' }],
          patterns: [{ regex: '(^|/)(mocks|api|data|screens|components|kit|app)(/|$)', message: 'src/lib/report may import only from src/lib (pure code). Fixtures live in src/mocks/reportDoc.ts and are seeded by src/data/report/instances.ts.' }],
        },
      ],
    },
  },
  {
    // Phase 7 boundary (R9): the pure report-HTML library (`src/lib/report/html/`, may not exist yet) is covered by the `src/lib/report/**/*.ts` rule
    // above; this block repeats it so that `.tsx` files cannot slip in there either. No React, no zustand, no fixtures/API/data/screens/kit/app.
    files: ['src/lib/report/html/**/*.{ts,tsx}'],
    ignores: ['**/*.test.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [{ name: 'react', message: 'src/lib/report/html is pure TypeScript: no React.' }, { name: 'zustand', message: 'src/lib/report/html is pure TypeScript: the store lives in src/data/report.' }],
          patterns: [{ regex: '(^|/)(mocks|api|data|screens|components|kit|app)(/|$)', message: 'src/lib/report/html may import only from src/lib (pure code). Fixtures live in src/mocks, the data layer in src/data.' }],
        },
      ],
    },
  },
  {
    // Phase 6 boundary (R2): the pure Wiz import library (registry, extractors, rule matcher, filters, builders, pipeline) knows nothing about
    // React, the API layer, screens or fixtures; the data layer (`data/wiz.ts`) and the store bridge are the only callers that touch the outside.
    files: ['src/lib/wiz/**/*.ts'],
    ignores: ['**/*.test.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [{ name: 'react', message: 'src/lib/wiz is pure TypeScript: no React.' }, { name: 'zustand', message: 'src/lib/wiz is pure TypeScript: the store lives in src/data/report.' }],
          patterns: [{ regex: '(^|/)(mocks|api|data|screens|components|kit|app)(/|$)', message: 'src/lib/wiz may import only from src/lib (pure code) and @legacy. Fixtures live in src/mocks, the network in src/data/wiz.ts.' }],
        },
      ],
    },
  },
  {
    // The report store may use fixture TYPES only; the two mock ports/seed modules are imported by exactly two files (below).
    files: ['src/data/report/**/*.{ts,tsx}'],
    ignores: ['**/*.test.{ts,tsx}', 'src/data/report/instances.ts', 'src/data/report/ports.ts'],
    rules: {
      'no-restricted-imports': ['error', { patterns: [{ regex: '(^|/)mocks(/|$)', allowTypeImports: true, message: 'src/data/report must not read fixtures (only `import type` from mocks/types).' }] }],
    },
  },
  {
    files: ['src/data/report/instances.ts', 'src/data/report/ports.ts'],
    rules: {
      'no-restricted-imports': ['error', { patterns: [{ regex: '(^|/)mocks/(?!reportDoc$|reportPorts$)', allowTypeImports: true, message: 'Only mocks/reportDoc (the seed) and mocks/reportPorts (the mock ports) may be imported by the report store.' }] }],
    },
  },
  { files: ['*.config.{js,ts}'], languageOptions: { globals: globals.node } },
);
