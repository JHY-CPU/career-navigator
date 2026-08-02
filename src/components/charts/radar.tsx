"use client";

/**
 * 能力雷达图
 *
 * 支持叠加两组数据做「今昔对比」，以及叠加目标岗位基准线做差距展示。
 * 这是「动态画像」在界面上最直观的体现。
 */
import ReactECharts from "echarts-for-react";
import { DIMENSIONS, type Radar } from "@/lib/domain/dimensions";

export interface RadarSeries {
  name: string;
  data: Radar;
  color: string;
  /** 虚线，用于画基准线 */
  dashed?: boolean;
  fill?: boolean;
}

export function RadarChart({
  series,
  height = 320,
  showLegend = true,
}: {
  series: RadarSeries[];
  height?: number;
  showLegend?: boolean;
}) {
  const option = {
    // 深色底不需要 ECharts 默认白底
    backgroundColor: "transparent",
    tooltip: {
      trigger: "item",
      backgroundColor: "#1a2540",
      borderColor: "#26324f",
      textStyle: { color: "#e8edf7", fontSize: 12 },
    },
    legend: showLegend
      ? {
          bottom: 0,
          itemWidth: 12,
          itemHeight: 8,
          textStyle: { color: "#a5b1c9", fontSize: 11 },
          data: series.map((s) => s.name),
        }
      : undefined,
    radar: {
      center: ["50%", showLegend ? "47%" : "52%"],
      radius: "66%",
      indicator: DIMENSIONS.map((d) => ({
        name: d.short,
        max: 100,
      })),
      shape: "polygon",
      splitNumber: 4,
      axisName: {
        color: "#a5b1c9",
        fontSize: 11,
      },
      splitLine: { lineStyle: { color: "#26324f" } },
      splitArea: {
        areaStyle: { color: ["transparent", "rgba(38,50,79,0.18)"] },
      },
      axisLine: { lineStyle: { color: "#26324f" } },
    },
    series: [
      {
        type: "radar",
        symbolSize: 4,
        emphasis: { focus: "series" },
        data: series.map((s) => ({
          name: s.name,
          value: DIMENSIONS.map((d) => s.data[d.key] ?? 0),
          lineStyle: {
            color: s.color,
            width: s.dashed ? 1.5 : 2,
            type: s.dashed ? "dashed" : "solid",
          },
          itemStyle: { color: s.color },
          areaStyle:
            s.fill === false || s.dashed
              ? undefined
              : { color: s.color, opacity: 0.16 },
        })),
      },
    ],
  };

  return (
    <ReactECharts
      option={option}
      style={{ height, width: "100%" }}
      opts={{ renderer: "svg" }}
      notMerge
    />
  );
}
