const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

module.exports = defineConfig([
  expoConfig,
  {
    ignores: ['dist/*', 'coverage/*', '.expo/*', 'local/*', 'expo-env.d.ts'],
  },
  {
    rules: {
      // Log em produção é por onde token, e-mail e resposta de servidor vazam
      // para quem tem o aparelho ligado num computador. O app não loga nada.
      'no-console': 'error',
      'no-eval': 'error',
      'no-implied-eval': 'error',
      'no-new-func': 'error',
      eqeqeq: ['error', 'always', { null: 'ignore' }],
    },
  },
  {
    files: ['**/*.ts', '**/*.tsx'],
    rules: {
      // Variável sem uso costuma ser resto de refatoração, e às vezes é o dado
      // que devia ter sido usado. O `_` na frente marca o descarte proposital.
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrors: 'none' },
      ],
    },
  },
  {
    // Os dublês usam `require` dentro de `jest.mock`, que é o que o Jest exige,
    // e os imports depois do `jest.mock` deixam visível o que é dublê. As
    // sondas de teste escrevem numa variável de fora para o teste ler — é o
    // jeito de observar um hook sem tela.
    files: ['src/__tests__/**', '**/__mocks__/**'],
    rules: {
      '@typescript-eslint/no-require-imports': 'off',
      'import/first': 'off',
      'react-hooks/globals': 'off',
    },
  },
  {
    files: ['jest.setup.js'],
    languageOptions: {
      globals: { jest: 'readonly', beforeAll: 'readonly', beforeEach: 'readonly' },
    },
  },
]);
