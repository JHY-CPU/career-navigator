/**
 * 图表的文字概括
 *
 * 抽出来放在 domain 层而不是留在组件里，理由：这段文字是读屏用户
 * 唯一能拿到的信息，写错了没有任何视觉线索能暴露问题。
 * 必须能被单元测试直接覆盖，而组件内部的私有函数测不到。
 *
 * 高危象限的阈值也在这里统一定义，供散点图的 markArea 与
 * zoneOf 判定共用——两处各写一个数字，改一个忘一个，
 * 图上标红的区域就会和文字描述对不上。
 */
import { DIMENSIONS, type Radar } from "./dimensions";

/** 高危象限：AI 替代风险高于此值 */
export const HIGH_RISK_THRESHOLD = 0.55;
/** 高危象限：不可替代性低于此值 */
export const LOW_IRREPLACEABILITY_THRESHOLD = 0.45;

export interface RadarSeriesData {
  name: string;
  data: Radar;
}

/**
 * 雷达图概括
 *
 * 不能只说「这是一张雷达图」——那等于没说。要给出最高最低维度
 * 和两组数据的差距方向，让人不看图也能拿到结论。
 */
export function buildRadarSummary(series: RadarSeriesData[]): string {
  if (series.length === 0) return "能力雷达图，暂无数据。";

  const main = series[0];
  const scored = DIMENSIONS.map((d) => ({
    label: d.label,
    v: Math.round(main.data[d.key] ?? 0),
  }));
  const sorted = [...scored].sort((a, b) => b.v - a.v);
  const top = sorted[0];
  const bottom = sorted[sorted.length - 1];
  const avg = Math.round(scored.reduce((s, x) => s + x.v, 0) / scored.length);

  const parts = [
    `八维能力雷达图。${main.name}平均 ${avg} 分，`,
    `最高是${top.label} ${top.v} 分，最低是${bottom.label} ${bottom.v} 分。`,
  ];

  // 有第二组数据时说明差距方向，这通常是用户最想知道的
  if (series.length > 1) {
    const ref = series[1];
    const gaps = DIMENSIONS.map((d) => ({
      label: d.label,
      gap: Math.round((ref.data[d.key] ?? 0) - (main.data[d.key] ?? 0)),
    }))
      .filter((g) => g.gap > 0)
      .sort((a, b) => b.gap - a.gap);

    if (gaps.length === 0) {
      parts.push(`对比${ref.name}，所有维度均已达到或超过。`);
    } else {
      const worst = gaps.slice(0, 3);
      parts.push(
        `对比${ref.name}，还有 ${gaps.length} 个维度存在差距，` +
          `差距最大的是${worst.map((g) => `${g.label}差 ${g.gap} 分`).join("、")}。`
      );
    }
  }

  parts.push("完整数值见下方数据表。");
  return parts.join("");
}

export interface ScatterPointData {
  name: string;
  aiRisk: number;
  irreplaceability: number;
  family: string;
  demandTrend: number;
  highlight?: boolean;
}

/** 四个象限的判定，与图上红色高危区域的阈值共用同一组常量 */
export function zoneOf(p: ScatterPointData): string {
  const risky = p.aiRisk >= HIGH_RISK_THRESHOLD;
  const low = p.irreplaceability < LOW_IRREPLACEABILITY_THRESHOLD;
  if (risky && low) return "高危";
  if (risky && !low) return "需主动用 AI 增效";
  if (!risky && !low) return "相对安全";
  return "稳定但天花板低";
}

/**
 * 散点图概括
 *
 * 散点图对读屏软件尤其不友好：位置信息全在坐标里。
 * 概括要把「谁在危险区」这个结论直接说出来，
 * 而不是让用户自己从数值推。
 */
export function buildScatterSummary(points: ScatterPointData[]): string {
  if (points.length === 0) return "岗位风险散点图，暂无数据。";

  const danger = points.filter((p) => zoneOf(p) === "高危");
  const mine = points.find((p) => p.highlight);

  const parts = [
    `岗位风险散点图，横轴是 AI 替代风险，纵轴是不可替代性，共 ${points.length} 个岗位。`,
  ];

  if (mine) {
    parts.push(
      `你的目标岗位「${mine.name}」替代风险 ${Math.round(mine.aiRisk * 100)}%，` +
        `不可替代性 ${Math.round(mine.irreplaceability * 100)}%，处于${zoneOf(mine)}区域。`
    );
  }

  if (danger.length > 0) {
    parts.push(
      `处于高危区域（替代风险高且不可替代性低）的有 ${danger.length} 个：` +
        `${danger.slice(0, 4).map((p) => p.name).join("、")}${
          danger.length > 4 ? "等" : ""
        }。`
    );
  } else {
    parts.push("没有岗位落在高危区域。");
  }

  parts.push("完整数值见下方数据表。");
  return parts.join("");
}
