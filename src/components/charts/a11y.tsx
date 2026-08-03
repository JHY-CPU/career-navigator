"use client";

/**
 * 图表的无障碍包装
 *
 * 原来两个核心图表（雷达图、散点图）对屏幕阅读器完全空白——
 * ECharts 渲染出的 SVG 里只有路径和坐标，没有任何语义。
 * 用户在最重要的两页什么信息也得不到。
 *
 * 做法不是只加一个 aria-label 就算完：一句话概括说不清 8 个维度的数值。
 * 这里给出三层：
 *   1. role="img" + aria-label：概括，让人知道这是什么图、大致结论
 *   2. 隐藏的数据表：屏幕阅读器可以按表格导航，逐行读出真实数值
 *   3. 可见的展开按钮：视力正常的用户也常常想看确切数字，
 *      与其让他们对着图猜，不如给张表
 *
 * SVG 本身标 aria-hidden，避免读屏软件把路径元素念一遍。
 */
import { useId, useState } from "react";
import { cx } from "@/components/ui/primitives";

export interface ChartTableColumn {
  key: string;
  label: string;
}

export interface ChartTableRow {
  /** 行首列，通常是维度名或岗位名 */
  label: string;
  cells: Record<string, string | number>;
}

export function ChartA11y({
  /** 图表类型与结论的一句话概括，读屏软件会先念这句 */
  summary,
  caption,
  columns,
  rows,
  children,
  defaultOpen = false,
}: {
  summary: string;
  caption: string;
  columns: ChartTableColumn[];
  rows: ChartTableRow[];
  children: React.ReactNode;
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const tableId = useId();

  return (
    <div>
      {/*
        图形部分：对读屏软件呈现为一张带说明的图片。
        内部 SVG 用 aria-hidden 屏蔽，否则会念出大量无意义的路径节点。
      */}
      <div role="img" aria-label={summary} aria-describedby={tableId}>
        <div aria-hidden="true">{children}</div>
      </div>

      <div className="mt-2 flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          aria-controls={tableId}
          className="rounded text-[11px] text-ink-3 underline-offset-2 hover:text-ink-2 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
        >
          {open ? "收起数据表" : "查看数据表"}
        </button>
        <span className="text-[11px] text-ink-3">{rows.length} 行数据</span>
      </div>

      {/*
        表格始终存在于 DOM 里，只在视觉上隐藏。
        用 hidden 属性会让读屏软件也读不到，那就白做了。
      */}
      <div
        id={tableId}
        className={cx("mt-2", open ? "block" : "sr-only")}
      >
        <table className="w-full border-collapse text-xs">
          <caption className="mb-1.5 text-left text-[11px] leading-relaxed text-ink-3">
            {caption}
          </caption>
          <thead>
            <tr className="border-b border-border text-left text-ink-3">
              <th scope="col" className="py-1.5 pr-3 font-normal">
                项目
              </th>
              {columns.map((c) => (
                <th key={c.key} scope="col" className="py-1.5 pr-3 font-normal">
                  {c.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.label} className="border-b border-border/40">
                <th
                  scope="row"
                  className="py-1.5 pr-3 text-left font-normal text-ink-2"
                >
                  {r.label}
                </th>
                {columns.map((c) => (
                  <td key={c.key} className="py-1.5 pr-3 font-mono text-ink-3">
                    {r.cells[c.key] ?? "—"}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
