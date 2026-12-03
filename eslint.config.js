import js from '@eslint/js';
import globals from 'globals';
import pluginVue from 'eslint-plugin-vue';
import { createNodeResolver } from 'eslint-plugin-import-x';
import { configs, plugins } from 'eslint-config-airbnb-extended';
import { fileURLToPath } from 'node:url';

// airbnb-extended only targets .js/.ts files; also apply its JS configs to .vue SFCs
const withVue = (config) => (config.files?.includes('**/*.js')
  ? { ...config, files: [...config.files, '**/*.vue'] }
  : config);

export default [
  {
    ignores: ['dist/**', 'node_modules/**'],
  },
  js.configs.recommended,
  ...[
    plugins.stylistic,
    plugins.importX,
    plugins.node,
    ...configs.base.recommended,
  ].map(withVue),
  // Node-specific rules only for server-side code, not the browser app in src/
  ...configs.node.recommended.map((config) => ({
    ...config,
    files: ['server/**/*.js', '*.js'],
  })),
  ...pluginVue.configs['flat/recommended'],
  {
    files: ['**/*.js', '**/*.vue'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      parserOptions: {
        ecmaVersion: 'latest',
      },
      globals: {
        ...globals.browser,
        ...globals.node,
      },
    },
    settings: {
      'import-x/parsers': {
        'vue-eslint-parser': ['.vue'],
      },
      'import-x/resolver-next': [
        createNodeResolver({
          alias: { '@': [fileURLToPath(new URL('./src', import.meta.url))] },
          extensions: ['.js', '.mjs', '.cjs', '.json', '.vue'],
        }),
      ],
      'import-x/extensions': ['.js', '.mjs', '.cjs', '.vue'],
    },
    rules: {
      'no-console': ['error', { allow: ['warn', 'error', 'table', 'info'] }],
      'no-debugger': process.env.NODE_ENV === 'production' ? 'error' : 'off',
      'no-template-curly-in-string': 'off',
      camelcase: 'off',
      'vue/no-v-html': 'off',
      'no-await-in-loop': 'off',
      'vue/no-lone-template': 'off',
      'import-x/extensions': 'off',
      // <script setup> SFCs have an implicit default export import-x can't see
      'import-x/default': 'off',
      'import-x/prefer-default-export': 'off',
      'import-x/no-extraneous-dependencies': 'off',
      'no-return-await': 'off',
      '@stylistic/max-len': ['error', { code: 200 }],
      'no-param-reassign': 'off',
      'no-unsafe-optional-chaining': 'off',
    },
  },
];
