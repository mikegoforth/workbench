import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const NO_SHELL =
  "Commands never go through a shell (SECURITY.md): use execFile or spawn with a fixed argument list.";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Keeps SECURITY.md's "never through a shell" true: no exec/execSync (they always use a
  // shell), and no `shell` option on the functions that otherwise don't.
  {
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: ["child_process", "node:child_process"].map((name) => ({ name, importNames: ["exec", "execSync"], message: NO_SHELL })),
        },
      ],
      "no-restricted-syntax": [
        "error",
        {
          selector: "CallExpression[callee.name=/^(spawn|spawnSync|execFile|execFileSync|fork)$/] Property[key.name='shell']:not([value.value=false])",
          message: NO_SHELL,
        },
        {
          selector: "CallExpression[callee.property.name=/^(spawn|spawnSync|execFile|execFileSync|fork)$/] Property[key.name='shell']:not([value.value=false])",
          message: NO_SHELL,
        },
        {
          selector: "MemberExpression[property.name=/^(exec|execSync)$/][object.callee.name='require'][object.arguments.0.value=/^(node:)?child_process$/]",
          message: NO_SHELL,
        },
      ],
    },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Desktop app build output (bundled main/preload scripts, packaged apps).
    "dist-electron/**",
    "release/**",
    // Coverage report (npm run test:coverage).
    "coverage/**",
  ]),
]);

export default eslintConfig;
