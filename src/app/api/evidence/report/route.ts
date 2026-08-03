/**
 * 能力证据报告：GET /api/evidence/report
 *
 * 输出 Markdown 直接下载。为什么是 Markdown 而不是 PDF：
 * 用户拿到后要改（面向不同岗位调整措辞、删掉不相关的条目），
 * PDF 改不了；Markdown 能贴进简历、贴进邮件、也能自己转 PDF。
 *
 * 报告里刻意保留「还可以补强」的部分——这份文件的用途是面试前自查，
 * 只列优点的报告帮不上忙。
 */
import { authedRaw } from "@/lib/api/handler";
import {
  listEvidence,
  evidenceByDimension,
  evidenceStats,
  EVIDENCE_KINDS,
} from "@/lib/domain/evidence";
import { profileSummary } from "@/lib/domain/profile";
import { toLocalDate } from "@/lib/domain/pacing";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = authedRaw((user) => {
  const items = listEvidence(user.id);
  const dims = evidenceByDimension(user.id);
  const stats = evidenceStats(user.id);
  const profile = profileSummary(user.id);
  const today = toLocalDate(new Date());

  const lines: string[] = [
    `# 能力证据报告`,
    "",
    `**${user.displayName}**　生成于 ${today}`,
    profile.targetRoleName ? `**目标岗位**：${profile.targetRoleName}` : "",
    "",
    "> 本报告由 AI 职业导航系统根据用户自己录入的成长证据生成。",
    "> 产出描述与判断过程均为用户本人撰写，系统不代笔——",
    "> 面试时被追问细节，代写的内容答不上第二层。",
    "",
    "---",
    "",
  ];

  if (items.length === 0) {
    lines.push(
      "## 尚无证据记录",
      "",
      "请先在系统的「成长证据链」页面记录至少一条产出。",
      ""
    );
    return markdownResponse(lines.join("\n"), today);
  }

  // ── 概览 ────────────────────────────────────────────────
  lines.push(
    "## 概览",
    "",
    `| 指标 | 数值 |`,
    `| --- | --- |`,
    `| 证据条数 | ${stats.total} |`,
    `| 覆盖能力维度 | ${stats.dimensionsCovered} / ${stats.dimensionsTotal} |`,
    `| 平均完整度 | ${Math.round(stats.avgCompleteness * 100)}% |`,
    ""
  );

  const byKind = Object.entries(stats.byKind)
    .map(
      ([k, n]) =>
        `${EVIDENCE_KINDS[k as keyof typeof EVIDENCE_KINDS]?.label ?? k} ${n} 条`
    )
    .join("　");
  if (byKind) lines.push(`**类型分布**：${byKind}`, "");

  // ── 按维度组织：面试官关心的是「这项能力你能证明什么」 ────
  lines.push("## 各维度的实证支撑", "");

  for (const d of dims) {
    const scoreText = d.assessed ? `自评 ${d.selfScore} 分` : "未自评";
    lines.push(`### ${d.label}（${scoreText}，${d.evidenceCount} 条证据）`, "");

    if (d.evidenceCount === 0) {
      lines.push(
        d.gapWarning
          ? `> ${d.gapWarning}`
          : "> 暂无证据支撑。",
        ""
      );
      continue;
    }

    if (d.gapWarning) lines.push(`> ${d.gapWarning}`, "");

    for (const ref of d.topEvidence) {
      const e = items.find((x) => x.id === ref.id);
      if (!e) continue;
      lines.push(`- **${e.title}**（${e.kindLabel}）：${firstSentence(e.artifact)}`);
    }
    lines.push("");
  }

  // ── 逐条明细：按说服力排序，面试前从上往下准备 ──────────
  lines.push(
    "---",
    "",
    "## 证据明细",
    "",
    "按自评说服力排序。面试准备时建议从前往后过，确保每条都能撑住两三轮追问。",
    ""
  );

  const sorted = items
    .slice()
    .sort((a, b) => b.strength - a.strength || b.completeness - a.completeness);

  for (const e of sorted) {
    lines.push(
      `### ${e.title}`,
      "",
      `**类型**：${e.kindLabel}　**说服力自评**：${"★".repeat(e.strength)}${"☆".repeat(
        5 - e.strength
      )}　**时间**：${e.happenedAt ?? e.createdAt.slice(0, 10)}`,
      ""
    );

    if (e.skills.length > 0) {
      lines.push(`**支撑技能**：${e.skills.map((s) => s.name).join("、")}`, "");
    }

    lines.push(`**做了什么**`, "", e.artifact, "");

    if (e.artifactUrl) lines.push(`**可查证链接**：${e.artifactUrl}`, "");
    if (e.outcome) lines.push(`**结果**：${e.outcome}`, "");

    if (e.judgment) {
      lines.push(
        `**当时的取舍判断**`,
        "",
        e.judgment,
        "",
        "> 这一栏是面试官最关注的部分。",
        ""
      );
    }

    if (e.setback) lines.push(`**踩过的坑与改进**`, "", e.setback, "");

    if (e.missingParts.length > 0) {
      lines.push(
        `**这条还可以补强**（面试前自查用）`,
        "",
        ...e.missingParts.map((m) => `- ${m}`),
        ""
      );
    }

    lines.push("---", "");
  }

  // ── 自查清单 ────────────────────────────────────────────
  if (stats.gapWarnings.length > 0) {
    lines.push(
      "## 面试前需要补的地方",
      "",
      "以下维度自评有分但缺少证据支撑，被追问时容易撑不住：",
      "",
      ...stats.gapWarnings.map((w) => `- **${w.label}**：${w.warning}`),
      ""
    );
  }

  lines.push(
    "## 关于本报告",
    "",
    "- 所有产出描述与判断过程由用户本人撰写，系统只负责追问引导与汇总",
    "- 「说服力自评」是用户自己的判断，不是系统评分",
    "- 证据不参与能力雷达图的分数计算：自评是「我认为我会」，",
    "  证据是「我能证明我做过」，两者不是一回事",
    "- 报告中保留了「还可以补强」的部分，因为它的用途是面试前自查，",
    "  只列优点的报告帮不上忙",
    ""
  );

  return markdownResponse(lines.filter((l) => l !== undefined).join("\n"), today);
});

/** 取第一句，用于维度小结里的一行摘要 */
function firstSentence(text: string): string {
  const m = text.match(/^[^。！？\n]{0,80}[。！？]?/);
  const s = (m?.[0] ?? text).trim();
  return s.length < text.trim().length ? `${s}` : s;
}

function markdownResponse(body: string, today: string): Response {
  return new Response(body, {
    headers: {
      "Content-Type": "text/markdown; charset=utf-8",
      // 文件名用 ASCII 加 RFC 5987 的 UTF-8 形式，兼容各浏览器
      "Content-Disposition": `attachment; filename="evidence-report-${today}.md"; filename*=UTF-8''${encodeURIComponent(
        `能力证据报告-${today}.md`
      )}`,
      "Cache-Control": "no-store",
    },
  });
}
