"use client";

/** 阶段时间线：横向甘特式条带，点击展开学习单元 */
import { cx, Tag } from "@/components/ui/primitives";

export interface PhaseView {
  id: string;
  seq: number;
  title: string;
  startMonth: number;
  endMonth: number;
  goal: string;
  targetRoleId: string | null;
  milestones: Array<{ title: string; metric: string }>;
  units: Array<{
    id: string;
    title: string;
    objective: string;
    estHours: number;
    status: string;
    resources: Array<{
      kind: string;
      title: string;
      url: string;
      provider: string;
      hours: number;
      isFree: boolean;
      isSimulated: boolean;
    }>;
  }>;
}

const PHASE_COLORS = ["#2dd4bf", "#60a5fa", "#a78bfa", "#fbbf24", "#f472b6"];

export function PhaseTimeline({
  phases,
  activeId,
  onSelect,
}: {
  phases: PhaseView[];
  activeId: string | null;
  onSelect: (id: string) => void;
}) {
  const total = Math.max(...phases.map((p) => p.endMonth), 1);

  return (
    <div>
      {/* 月份刻度 */}
      <div className="relative mb-1 h-4">
        {Array.from({ length: Math.ceil(total / 6) + 1 }).map((_, i) => {
          const month = i * 6;
          if (month > total) return null;
          return (
            <span
              key={i}
              className="absolute -translate-x-1/2 font-mono text-[10px] text-ink-3"
              style={{ left: `${(month / total) * 100}%` }}
            >
              {month === 0 ? "现在" : `${month}月`}
            </span>
          );
        })}
      </div>

      <div className="space-y-2">
        {phases.map((p, i) => {
          const color = PHASE_COLORS[i % PHASE_COLORS.length];
          const left = (p.startMonth / total) * 100;
          const width = ((p.endMonth - p.startMonth) / total) * 100;
          const done = p.units.filter((u) => u.status === "done").length;
          const skipped = p.units.filter((u) => u.status === "skipped").length;
          const active = activeId === p.id;

          return (
            <button
              key={p.id}
              onClick={() => onSelect(p.id)}
              className="block w-full text-left"
            >
              <div className="relative h-11">
                <div
                  className={cx(
                    "absolute inset-y-0 flex items-center rounded-lg border px-3 transition-all",
                    active ? "ring-2" : "hover:brightness-110"
                  )}
                  style={{
                    left: `${left}%`,
                    width: `${Math.max(width, 22)}%`,
                    background: `${color}1f`,
                    borderColor: `${color}59`,
                    ...(active ? { boxShadow: `0 0 0 2px ${color}` } : {}),
                  }}
                >
                  <div className="min-w-0">
                    <p
                      className="truncate text-xs font-medium"
                      style={{ color }}
                    >
                      {p.seq}. {p.title}
                    </p>
                    <p className="truncate text-[10px] text-ink-3">
                      {p.endMonth - p.startMonth} 个月 · {p.units.length} 个单元
                      {done > 0 ? ` · 完成 ${done}` : ""}
                      {skipped > 0 ? ` · 跳过 ${skipped}` : ""}
                    </p>
                  </div>
                </div>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function ResourceBadge({
  resource,
}: {
  resource: PhaseView["units"][number]["resources"][number];
}) {
  const kindLabels: Record<string, string> = {
    course: "课程",
    doc: "文档",
    book: "书",
    project: "实战",
    certification: "认证",
  };

  const inner = (
    <>
      <span className="text-ink-2">{resource.title}</span>
      <span className="ml-1.5 text-[10px] text-ink-3">
        {resource.provider} · {resource.hours}h
      </span>
    </>
  );

  return (
    <div className="flex items-start gap-1.5 text-xs">
      <Tag tone={resource.kind === "project" ? "brand" : "neutral"}>
        {kindLabels[resource.kind] ?? resource.kind}
      </Tag>
      <div className="min-w-0 flex-1">
        {resource.url ? (
          <a
            href={resource.url}
            target="_blank"
            rel="noreferrer noopener"
            className="hover:text-brand hover:underline"
          >
            {inner}
          </a>
        ) : (
          <span>{inner}</span>
        )}
        {resource.isSimulated ? (
          <span className="ml-1.5 text-[10px] text-ink-3">（模拟条目）</span>
        ) : null}
      </div>
    </div>
  );
}
