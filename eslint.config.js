import js from '@eslint/js'
import reactHooks from 'eslint-plugin-react-hooks'
import globals from 'globals'
import tseslint from 'typescript-eslint'

export default tseslint.config(
  { ignores: ['dist', 'dist-*', '.wrangler', 'engine/target', 'playwright-report', 'test-results'] },
  js.configs.recommended,
  ...tseslint.configs.strict,
  reactHooks.configs.flat.recommended,
  {
    languageOptions: { globals: { ...globals.browser, ...globals.node } },
    // `noUncheckedIndexedAccess` makes the odd assertion necessary in number loops.
    rules: { '@typescript-eslint/no-non-null-assertion': 'off' },
  },
)
