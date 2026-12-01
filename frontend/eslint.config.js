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
  { files: ['*.config.{js,ts}'], languageOptions: { globals: globals.node } },
);
