"use client";

/** 步骤 4-6：兴趣测评、技能自评、目标与约束 */
import { useMemo, useState } from "react";
import {
  Label,
  TextInput,
  NumberInput,
  TextArea,
  ScoreSlider,
  LikertScale,
} from "@/components/ui/form";
import { Button, Card, Tag, Progress, cx } from "@/components/ui/primitives";
import {
  RIASEC_QUESTIONS,
  RIASEC_TYPES,
  scoreRiasec,
  riasecCode,
  topRiasec,
  type RiasecKey,
} from "@/lib/domain/riasec";
import { DIMENSION_MAP, type DimensionKey } from "@/lib/domain/dimensions";
import type { Draft, RoleOption, SkillOption } from "./types";

type Setter = (patch: Partial<Draft>) => void;

const SKILL_LEVELS = ["没接触过", "了解概念", "能在指导下做", "能独立做", "能带别人做"];

export function StepInterests({ draft, set }: { draft: Draft; set: Setter }) {
  const answered = Object.keys(draft.riasec).length;
  const scores = useMemo(() => scoreRiasec(draft.riasec), [draft.riasec]);
  const done = answered === RIASEC_QUESTIONS.length;

  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-border bg-surface-2/40 px-3 py-2.5">
        <p className="text-xs leading-relaxed text-ink-2">
          这是霍兰德职业兴趣测评的<strong className="text-ink">简版（12 题）</strong>
          ，用于在多条可行路线之间做加权取舍，
          <strong className="text-ink">不作为能力判断依据</strong>
          。完整版有 60 题，如需精确结果建议做专业测评。
        </p>
      </div>

      <Progress value={(answered / RIASEC_QUESTIONS.length) * 100} label="作答进度" />

      <div className="space-y-3">
        {RIASEC_QUESTIONS.map((q, i) => (
          <div key={q.id} className="rounded-lg border border-border p-3">
            <p className="mb-2 text-sm text-ink">
              <span className="mr-1.5 font-mono text-xs text-ink-3">
                {String(i + 1).padStart(2, "0")}
              </span>
              {q.text}
            </p>
            <LikertScale
              value={draft.riasec[q.id] ?? null}
              onChange={(v) => set({ riasec: { ...draft.riasec, [q.id]: v } })}
            />
          </div>
        ))}
      </div>

      {done ? (
        <Card className="p-4">
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium text-ink">
              你的霍兰德代码：
              <span className="ml-1 font-mono text-brand">{riasecCode(scores)}</span>
            </span>
          </div>
          <div className="mt-3 space-y-2">
            {topRiasec(scores, 6).map((k: RiasecKey) => (
              <div key={k}>
                <div className="flex justify-between text-xs">
                  <span className="text-ink-2">
                    {RIASEC_TYPES[k].name}
                    <span className="ml-1.5 text-ink-3">{RIASEC_TYPES[k].desc}</span>
                  </span>
                  <span className="font-mono text-ink-3">{scores[k]}</span>
                </div>
                <Progress value={scores[k]} />
              </div>
            ))}
          </div>
        </Card>
      ) : null}
    </div>
  );
}

export function StepSkills({
  draft,
  set,
  skills,
  targetRoleId,
}: {
  draft: Draft;
  set: Setter;
  skills: SkillOption[];
  targetRoleId: string | null;
}) {
  const [filter, setFilter] = useState<string>("all");

  const byDimension = useMemo(() => {
    const groups = new Map<string, SkillOption[]>();
    for (const s of skills) {
      if (!groups.has(s.dimension)) groups.set(s.dimension, []);
      groups.get(s.dimension)!.push(s);
    }
    return groups;
  }, [skills]);

  const rated = Object.keys(draft.skills).length;

  const visible =
    filter === "all"
      ? byDimension
      : new Map([[filter, byDimension.get(filter) ?? []]]);

  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-border bg-surface-2/40 px-3 py-2.5">
        <p className="text-xs leading-relaxed text-ink-2">
          按「我现在能做到什么程度」来评，不用追求准确。
          <strong className="text-ink">至少评 5 项</strong>
          差距计算才有意义。评过的技能会汇总成雷达图对应维度的分数。
        </p>
      </div>

      <div className="flex items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          <button
            onClick={() => setFilter("all")}
            className={cx(
              "rounded-md border px-2 py-1 text-xs",
              filter === "all"
                ? "border-brand bg-brand/12 text-brand"
                : "border-border text-ink-3 hover:text-ink-2"
            )}
          >
            全部
          </button>
          {[...byDimension.keys()].map((d) => (
            <button
              key={d}
              onClick={() => setFilter(d)}
              className={cx(
                "rounded-md border px-2 py-1 text-xs",
                filter === d
                  ? "border-brand bg-brand/12 text-brand"
                  : "border-border text-ink-3 hover:text-ink-2"
              )}
            >
              {DIMENSION_MAP[d as DimensionKey]?.short ?? d}
            </button>
          ))}
        </div>
        <Tag tone={rated >= 5 ? "ok" : "warn"}>已评 {rated} 项</Tag>
      </div>

      <div className="space-y-4">
        {[...visible.entries()].map(([dim, list]) => (
          <div key={dim}>
            <p className="mb-2 text-xs font-medium" style={{ color: DIMENSION_MAP[dim as DimensionKey]?.color }}>
              {DIMENSION_MAP[dim as DimensionKey]?.label ?? dim}
            </p>
            <div className="space-y-3 rounded-lg border border-border p-3">
              {list.map((s) => {
                const has = draft.skills[s.id] !== undefined;
                return (
                  <div key={s.id}>
                    {has ? (
                      <ScoreSlider
                        label={s.name}
                        hint={s.summary}
                        levels={SKILL_LEVELS}
                        value={draft.skills[s.id]}
                        onChange={(v) =>
                          set({ skills: { ...draft.skills, [s.id]: v } })
                        }
                      />
                    ) : (
                      <button
                        onClick={() =>
                          set({ skills: { ...draft.skills, [s.id]: 40 } })
                        }
                        className="flex w-full items-baseline justify-between gap-2 rounded-md px-1 py-1 text-left hover:bg-surface-2/60"
                      >
                        <span className="text-sm text-ink-2">{s.name}</span>
                        <span className="shrink-0 text-xs text-ink-3">+ 评这项</span>
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>
      {targetRoleId ? (
        <p className="text-[11px] text-ink-3">
          提示：目标岗位要求的技能会在下一步保存后自动出现在成长面板的「优先补齐」里。
        </p>
      ) : null}
    </div>
  );
}

export function StepTarget({
  draft,
  set,
  roles,
}: {
  draft: Draft;
  set: Setter;
  roles: RoleOption[];
}) {
  const families = useMemo(() => {
    const g = new Map<string, RoleOption[]>();
    for (const r of roles) {
      if (!g.has(r.family)) g.set(r.family, []);
      g.get(r.family)!.push(r);
    }
    return g;
  }, [roles]);

  return (
    <div className="space-y-5">
      <div>
        <Label required hint="没有目标就没有基准线，雷达图差距和匹配度都无法计算">
          目标岗位
        </Label>
        <div className="space-y-3">
          {[...families.entries()].map(([family, list]) => (
            <div key={family}>
              <p className="mb-1.5 text-xs text-ink-3">{family}</p>
              <div className="grid gap-2 sm:grid-cols-2">
                {list.map((r) => {
                  const active = draft.targetRoleId === r.id;
                  return (
                    <button
                      key={r.id}
                      onClick={() => set({ targetRoleId: r.id })}
                      className={cx(
                        "rounded-lg border px-3 py-2 text-left transition-colors",
                        active
                          ? "border-brand bg-brand/12"
                          : "border-border hover:border-ink-3"
                      )}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={cx(
                            "text-sm",
                            active ? "text-brand" : "text-ink-2"
                          )}
                        >
                          {r.name}
                        </span>
                        <span className="shrink-0 font-mono text-[11px]">
                          <span
                            style={{
                              color:
                                r.demand_trend > 0.1
                                  ? "var(--color-ok)"
                                  : r.demand_trend < -0.05
                                    ? "var(--color-danger)"
                                    : "var(--color-ink-3)",
                            }}
                          >
                            {r.demand_trend > 0 ? "+" : ""}
                            {Math.round(r.demand_trend * 100)}%
                          </span>
                        </span>
                      </div>
                      <p className="mt-0.5 text-[11px] text-ink-3">
                        AI 替代风险 {Math.round(r.ai_risk * 100)}%
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </div>

      <div>
        <Label hint="你的顾虑、想法、纠结的点都可以写。这会影响路径叙事的角度">
          用一句话说说你的想法
        </Label>
        <TextArea
          value={draft.targetNote}
          onChange={(v) => set({ targetNote: v })}
          placeholder="担心前端被 AI 替代，想转 AI 应用方向但不知道从哪切入"
          rows={2}
          max={500}
        />
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <Label required hint="不知道你有多少时间，排出来的计划大概率完不成">
            每周能投入多少小时
          </Label>
          <NumberInput
            value={draft.weeklyHours}
            onChange={(v) => set({ weeklyHours: v })}
            placeholder="10"
            min={0}
            max={80}
            suffix="小时"
          />
        </div>
        <div>
          <Label hint="影响推荐免费还是付费资源">学习预算（每月）</Label>
          <NumberInput
            value={draft.budget}
            onChange={(v) => set({ budget: v })}
            placeholder="0 表示只用免费资源"
            min={0}
            suffix="元"
          />
        </div>
      </div>

      <label className="flex cursor-pointer items-center gap-2">
        <input
          type="checkbox"
          checked={draft.relocate}
          onChange={(e) => set({ relocate: e.target.checked })}
          className="size-4 accent-brand"
        />
        <span className="text-sm text-ink-2">可以考虑换城市</span>
      </label>

      <div>
        <Label hint="比如「时间碎片化，需要能随时中断续上的学习方式」">
          其他约束（选填）
        </Label>
        <TextInput
          value={draft.constraintNote}
          onChange={(v) => set({ constraintNote: v })}
          placeholder="工作日加班多，主要靠周末"
          max={300}
        />
      </div>
    </div>
  );
}
