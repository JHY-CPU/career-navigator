/**
 * 测试启动器
 *
 * 存在的唯一理由：给测试进程设 DATABASE_PATH=:memory:，
 * 让回归测试不碰开发库 data/app.db。
 *
 * 为什么不在 package.json 里直接写 `DATABASE_PATH=:memory: tsx ...`：
 * 那是 POSIX 语法，Windows 的 cmd 不认。为一个环境变量装 cross-env
 * 又多一个依赖，用 Node 起子进程更省事，也跨平台。
 */
import { spawn } from "node:child_process";

const args = ["--test", "tests/*.test.ts"];
const child = spawn("npx", ["tsx", ...args], {
  stdio: "inherit",
  shell: true,
  env: { ...process.env, DATABASE_PATH: ":memory:" },
});

child.on("exit", (code) => process.exit(code ?? 1));
child.on("error", (err) => {
  console.error("启动测试失败：", err.message);
  process.exit(1);
});
