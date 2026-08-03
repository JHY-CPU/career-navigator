import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // 小程序工程是另一套运行时：只支持 CommonJS require，
    // 且有 Page/App/wx/my 等框架全局。用 Web 端的规则去检查它
    // 只会产出无法修复的报错——小程序不能改成 ESM。
    "mini-programs/**",
    // 知识库导出产物，由 npm run kb:export 生成
    "kb-export/**",
  ]),
]);

export default eslintConfig;
