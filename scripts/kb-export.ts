/**
 * 导出知识库文档：npm run kb:export
 *
 * 产物在 kb-export/ 目录，可直接上传到百宝箱知识库。
 * 同时生成 manifest.json 说明切分策略与文档清单，
 * 作为「知识库构建方法说明」的交付材料。
 */
import { mkdirSync, writeFileSync, rmSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { ensureDb } from "../src/lib/db/migrate";
import { seedAll } from "../src/lib/seed";
import { buildKbDocs, buildKbManifest } from "../src/lib/platform/kb-export";

const OUT_DIR = join(process.cwd(), "kb-export");

function main() {
  ensureDb();
  const seed = seedAll();
  if (!seed.skipped) {
    console.log(
      `图谱数据已初始化：${seed.roles} 岗位 / ${seed.skills} 技能 / ${seed.courses} 资源`
    );
  }

  const docs = buildKbDocs();
  if (docs.length === 0) {
    console.error("没有可导出的文档，请先确认图谱数据已初始化");
    process.exit(1);
  }

  // 清空旧产物，避免上次导出的残留文件混进知识库
  if (existsSync(OUT_DIR)) rmSync(OUT_DIR, { recursive: true, force: true });
  mkdirSync(OUT_DIR, { recursive: true });

  for (const doc of docs) {
    const path = join(OUT_DIR, doc.filename);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, doc.content, "utf8");
  }

  const manifest = buildKbManifest(docs);
  writeFileSync(
    join(OUT_DIR, "manifest.json"),
    JSON.stringify(manifest, null, 2),
    "utf8"
  );

  // 顺带生成一份 README，让拿到这个目录的人知道怎么用
  const readme = [
    "# 知识库导出产物",
    "",
    `生成时间：${manifest.generatedAt}`,
    "",
    "## 内容",
    "",
    `共 ${manifest.docCount} 篇文档，${manifest.totalChars} 字符，平均每篇 ${manifest.avgChars} 字符。`,
    "",
    ...Object.entries(manifest.byCategory).map(([k, v]) => `- ${k}：${v} 篇`),
    "",
    "## 切分策略",
    "",
    manifest.chunkingStrategy,
    "",
    "## 上传到百宝箱知识库",
    "",
    "1. 登录 https://b.tbox.cn，进入企业版工作空间",
    "2. 打开「知识库」，新建知识库（建议命名：职业发展知识图谱）",
    "3. 选择批量上传，把本目录下 `roles/`、`dimensions/`、`methodology/`、`resources/` 四个子目录的 .md 文件全部上传",
    "4. 切分方式选择「按标题切分」或「不切分」——文档本身已按语义单元组织好，",
    "   再按固定字数二次切分会把表格和上下文切散",
    "5. 上传完成后在智能体编排里挂载该知识库",
    "",
    "## 效果评估",
    "",
    "运行 `npm run kb:eval` 会用 25 个问题检查知识库的命中情况，",
    "输出每题的期望关键词与实际召回文档，生成评估报告。",
    "",
    "## 数据性质",
    "",
    "所有文档中的需求指数、薪资、供需缺口等数值均为参考公开行业报告构造的模拟数据，",
    "每篇文档开头都有明确标注，确保被单独检索时模型也能看到这个前提。",
    "",
  ].join("\n");

  writeFileSync(join(OUT_DIR, "README.md"), readme, "utf8");

  console.log(`\n已导出到 ${OUT_DIR}`);
  console.log(`  ${manifest.docCount} 篇文档，平均 ${manifest.avgChars} 字符`);
  for (const [k, v] of Object.entries(manifest.byCategory)) {
    console.log(`  ${k}：${v} 篇`);
  }

  // 提示粒度异常的文档，太长的检索效果差，太短的没信息量
  const tooLong = docs.filter((d) => d.chars > 4000);
  const tooShort = docs.filter((d) => d.chars < 300);
  if (tooLong.length > 0) {
    console.log(
      `\n注意：${tooLong.length} 篇超过 4000 字符，建议进一步拆分：` +
        tooLong.map((d) => `${d.filename}(${d.chars})`).join(", ")
    );
  }
  if (tooShort.length > 0) {
    console.log(
      `注意：${tooShort.length} 篇不足 300 字符，信息量可能偏低：` +
        tooShort.map((d) => `${d.filename}(${d.chars})`).join(", ")
    );
  }
}

main();
