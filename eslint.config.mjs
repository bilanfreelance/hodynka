// Лише помилки, які збірка пропускає, а екран від них падає: забутий import, невідома змінна. Запуск: npm run lint
import globals from 'globals'; import react from 'eslint-plugin-react';
export default [{ files: ['src/**/*.{js,jsx}'], plugins: { react }, languageOptions: { sourceType: 'module', parserOptions: { ecmaFeatures: { jsx: true } }, globals: { ...globals.browser, ...globals.serviceworker, __EN__: 'readonly', __STAY__: 'readonly' } }, linterOptions: { reportUnusedDisableDirectives: false },
  rules: { 'no-undef': 'error', 'react/jsx-no-undef': 'error', 'no-const-assign': 'error', 'no-dupe-keys': 'error' } }];
