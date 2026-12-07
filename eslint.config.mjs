// Reglas que hacen cumplir la arquitectura (skill arquitectura-proyecto-ruiz).
import js from '@eslint/js'
import tseslint from 'typescript-eslint'

const sintaxisProhibida = [
  {
    selector:
      "CallExpression[callee.property.name='split'][callee.object.callee.property.name='toISOString']",
    message: "No uses toISOString().split('T')[0]: usa hoyMx() de @ruiz/dominio (A-06).",
  },
  {
    selector: "JSXAttribute[name.name='dangerouslySetInnerHTML']",
    message: 'dangerouslySetInnerHTML está prohibido (C-08).',
  },
]

export default tseslint.config(
  { ignores: ['**/node_modules/**', '**/.next/**', '**/.turbo/**', '**/dist/**', '**/next-env.d.ts', '**/migraciones/**', '**/playwright-report/**', '**/test-results/**', '**/e2e/.estado/**', '**/.backups/**', '**/.storage/**'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      // `_nombre` = descartado a propósito (p. ej. al quitar campos que no deben salir).
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_', ignoreRestSiblings: true }],
      // Rechazamos caracteres de control a propósito en los textos capturados.
      'no-control-regex': 'off',
      'no-restricted-syntax': ['error', ...sintaxisProhibida],
    },
  },
  {
    // El dominio es puro: no importa nada del proyecto ni toca el reloj.
    files: ['packages/dominio/src/**'],
    rules: {
      'no-restricted-imports': ['error', { patterns: [{ group: ['@ruiz/*'], message: '@ruiz/dominio no importa nada del proyecto.' }] }],
      'no-restricted-syntax': [
        'error',
        ...sintaxisProhibida,
        { selector: "NewExpression[callee.name='Date'][arguments.length=0]", message: 'El dominio recibe la fecha como parámetro.' },
        { selector: "CallExpression[callee.object.name='Date'][callee.property.name='now']", message: 'El dominio recibe la fecha como parámetro.' },
      ],
    },
  },
  {
    // Las apps escriben solo a través de @ruiz/operaciones.
    files: ['apps/**'],
    rules: {
      'no-restricted-imports': [
        'error',
        { patterns: [{ group: ['@ruiz/db', '@ruiz/db/*'], allowTypeImports: true, message: 'Las apps no usan la base directo: llama a una operación de @ruiz/operaciones.' }] },
      ],
    },
  },
)
