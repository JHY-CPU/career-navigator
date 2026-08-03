"use client";

/**
 * AI 替代风险 × 不可替代性 双轴散点图
 *
 * 这张图是整个趋势页最想让用户看懂的一件事：
 * 你所在的位置，和你想去的位置，在这两个轴上差多远。
 * 四个象限各有明确含义，右下角是最危险的区域。
 */
import ReactECharts from "echarts-for-react";
import {
  buildScatterSummary,
  zoneOf,
  HIGH_RISK_THRESHOLD,
  LOW_IRREPLACEABILITY_THRESHOLD,
  type ScatterPointData,
} from "@/lib/domain/chart-summary";
import { ChartA11y } from "./a11y";

export type ScatterPoint = ScatterPointData;

const FAMILY_COLORS: Record<string, string> = {
  技术: "#2dd4bf",
  产品: "#a78bfa",
  数据: "#60a5fa",
  设计: "#f472b6",
  运营: "#fbbf24",
  职能: "#94a3b8",
};

export function RiskScatter({
  points,
  height = 380,
}: {
  points: ScatterPoint[];
  height?: number;
}) {
  const families = [...new Set(points.map((p) => p.family))];

  const option = {
    backgroundColor: "transparent",
    tooltip: {
      backgroundColor: "#1a2540",
      borderColor: "#26324f",
      textStyle: { color: "#e8edf7", fontSize: 12 },
      formatter: (p: { data: { value: number[]; name: string; raw: ScatterPoint } }) => {
        const r = p.data.raw;
        const trend = Math.round(r.demandTrend * 100);
        return [
          `<strong>${r.name}</strong>`,
          `AI 替代风险 ${Math.round(r.aiRisk * 100)}%`,
          `不可替代性 ${Math.round(r.irreplaceability * 100)}%`,
          `需求同比 ${trend > 0 ? "+" : ""}${trend}%`,
        ].join("<br/>");
      },
    },
    legend: {
      bottom: 0,
      itemWidth: 10,
      itemHeight: 10,
      textStyle: { color: "#a5b1c9", fontSize: 11 },
      data: families,
    },
    grid: { left: 52, right: 24, top: 30, bottom: 46 },
    xAxis: {
      name: "AI 替代风险 →",
      nameLocation: "middle",
      nameGap: 26,
      nameTextStyle: { color: "#6b7896", fontSize: 11 },
      min: 0,
      max: 1,
      axisLabel: {
        color: "#6b7896",
        fontSize: 10,
        formatter: (v: number) => `${Math.round(v * 100)}%`,
      },
      splitLine: { lineStyle: { color: "#26324f", type: "dashed" } },
      axisLine: { lineStyle: { color: "#26324f" } },
    },
    yAxis: {
      name: "不可替代性 →",
      nameLocation: "middle",
      nameGap: 36,
      nameTextStyle: { color: "#6b7896", fontSize: 11 },
      min: 0,
      max: 1,
      axisLabel: {
        color: "#6b7896",
        fontSize: 10,
        formatter: (v: number) => `${Math.round(v * 100)}%`,
      },
      splitLine: { lineStyle: { color: "#26324f", type: "dashed" } },
      axisLine: { lineStyle: { color: "#26324f" } },
    },
    series: families.map((family) => ({
      name: family,
      type: "scatter",
      symbolSize: (val: number[]) => {
        const raw = points.find(
          (p) => p.aiRisk === val[0] && p.irreplaceability === val[1]
        );
        return raw?.highlight ? 20 : 11;
      },
      itemStyle: {
        color: FAMILY_COLORS[family] ?? "#94a3b8",
        borderColor: "#0b1020",
        borderWidth: 1,
      },
      label: {
        show: true,
        position: "right",
        color: "#a5b1c9",
        fontSize: 10,
        formatter: (p: { data: { raw: ScatterPoint } }) =>
          p.data.raw.highlight ? `★ ${p.data.raw.name}` : "",
      },
      data: points
        .filter((p) => p.family === family)
        .map((p) => ({
          name: p.name,
          value: [p.aiRisk, p.irreplaceability],
          raw: p,
          ...(p.highlight
            ? {
                itemStyle: {
                  color: "#fbbf24",
                  borderColor: "#fff",
                  borderWidth: 2,
                  shadowBlur: 12,
                  shadowColor: "#fbbf24",
                },
              }
            : {}),
        })),
      // 高危象限的红色区域。阈值与 zoneOf 共用同一组常量，
      // 否则图上标红的范围会和数据表里的「高危」判定对不上
      markArea: {
        silent: true,
        itemStyle: { color: "rgba(248,113,113,0.06)" },
        data: [
          [
            { xAxis: HIGH_RISK_THRESHOLD, yAxis: 0 },
            { xAxis: 1, yAxis: LOW_IRREPLACEABILITY_THRESHOLD },
          ],
        ],
      },
    })),
  };

  /**
   * 散点图对读屏软件尤其不友好：位置信息全在坐标里。
   * 概括要把「谁在危险区」这个结论直接说出来，
   * 而不是让用户自己从数值推。
   */
  const summary = buildScatterSummary(points);

  const rows = [...points]
    .sort((a, b) => b.aiRisk - a.aiRisk)
    .map((p) => ({
      label: p.highlight ? `${p.name}（你的目标）` : p.name,
      cells: {
        family: p.family,
        risk: `${Math.round(p.aiRisk * 100)}%`,
        irr: `${Math.round(p.irreplaceability * 100)}%`,
        trend: `${p.demandTrend > 0 ? "+" : ""}${Math.round(p.demandTrend * 100)}%`,
        zone: zoneOf(p),
      },
    }));

  return (
    <ChartA11y
      summary={summary}
      caption={
        "各岗位的 AI 替代风险与不可替代性对照。" +
        "「高危区」指替代风险高于 55% 且不可替代性低于 45% 的岗位。" +
        "按替代风险从高到低排列。"
      }
      columns={[
        { key: "family", label: "岗位族" },
        { key: "risk", label: "AI 替代风险" },
        { key: "irr", label: "不可替代性" },
        { key: "trend", label: "需求同比" },
        { key: "zone", label: "所处区域" },
      ]}
      rows={rows}
    >
      <ReactECharts
        option={option}
        style={{ height, width: "100%" }}
        opts={{ renderer: "svg" }}
        notMerge
      />
    </ChartA11y>
  );
}

