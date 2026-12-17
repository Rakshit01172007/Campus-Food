import tseslint from "typescript-eslint";

export default [
  { ignores: [".next*/**", "node_modules/**", "playwright-report/**", "test-results/**", ".campus-demo/**"] },
  ...tseslint.configs.recommended,
];
