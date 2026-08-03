/**
 * 把 shared/ 同步进两个小程序工程的 utils/
 *
 * 为什么要复制而不是直接 require：小程序编译器不允许引用项目根目录
 * 之外的文件，而两个工程的根分别是 alipay/ 和 wechat/。
 * `require("../../../shared/radar")` 在 IDE 里会直接报错。
 *
 * 复制的代价是可能漂移，所以：
 *   1. 生成文件头部写明「自动生成，不要直接改」
 *   2. --check 模式对比内容，不一致就非零退出，可以挂到 CI 或提交前检查
 *
 * 用法：
 *   node mini-programs/sync-shared.js          同步
 *   node mini-programs/sync-shared.js --check   只检查是否漂移
 */
const { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync } = require("node:fs");
const { join, dirname } = require("node:path");

const ROOT = __dirname;
const SHARED = join(ROOT, "shared");
const TARGETS = [join(ROOT, "alipay", "utils"), join(ROOT, "wechat", "utils")];

const BANNER = [
  "/**",
  " * 本文件由 mini-programs/sync-shared.js 自动生成，请勿直接修改。",
  " * 源文件：mini-programs/shared/{name}",
  " * 改完源文件后运行：node mini-programs/sync-shared.js",
  " */",
  "",
].join("\n");

function jsFiles() {
  return readdirSync(SHARED).filter((f) => f.endsWith(".js"));
}

function build(name) {
  const src = readFileSync(join(SHARED, name), "utf8");
  return BANNER.replace("{name}", name) + src;
}

const checkOnly = process.argv.includes("--check");
let drift = 0;
let synced = 0;

for (const name of jsFiles()) {
  const content = build(name);
  for (const dir of TARGETS) {
    const dest = join(dir, name);
    if (checkOnly) {
      const current = existsSync(dest) ? readFileSync(dest, "utf8") : null;
      if (current !== content) {
        console.error(`漂移：${dest}`);
        drift++;
      }
      continue;
    }
    mkdirSync(dirname(dest), { recursive: true });
    writeFileSync(dest, content, "utf8");
    synced++;
  }
}

if (checkOnly) {
  if (drift > 0) {
    console.error(
      `\n${drift} 个文件与 shared/ 不一致。运行 node mini-programs/sync-shared.js 同步。`
    );
    process.exit(1);
  }
  console.log(`shared/ 与两个小程序工程一致（${jsFiles().length} 个文件 ×2）`);
} else {
  console.log(`已同步 ${synced} 个文件到 alipay/utils 与 wechat/utils`);
}
