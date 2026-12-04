import js from '@eslint/js';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export function createBaseConfig({ browser = false, node = false } = {}) {
  return tseslint.config(
    {
      ignores: ['dist/**', 'dist-electron/**', 'release/**', 'node_modules/**', '.turbo/**'],
    },
    js.configs.recommended,
    ...tseslint.configs.recommended,
    {
      languageOptions: {
        ecmaVersion: 2022,
        sourceType: 'module',
        globals: {
          ...(browser ? globals.browser : {}),
          ...(node ? globals.node : {}),
        },
      },
      rules: {
        '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
        '@typescript-eslint/no-explicit-any': 'error',
        'no-console': ['warn', { allow: ['warn', 'error'] }],
      },
    }
  );
}

export default createBaseConfig({ node: true });
