"use client";

/**
 * 成长轨迹与周复盘
 *
 * 雷达图今昔叠加是这一页的核心：让「有没有变化」这件事可见。
 * 光看当前分数看不出进展，看到起点和现在叠在一起才有意义。
 */
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Button,
  Card,
  CardHeader,
  CardBody,
  Spinner,
  Tag,
  Empty,
  Progress,
} from "@/components/ui/primitives";
import { RadarChart } from "@/components/charts/radar";
import { DIMENSION_MAP, type DimensionKey, type Radar } from "@/lib/domain/dimensions";

interface Point {
  label: string;
  radar: Radar;
  overall: number;
  matchScore: number | null;
  createdAt: string;
}

interface Delta {
  dimension: DimensionKey;
  label: string;
  from: number;
  to: number;
  delta: number;
}

interface Adjustment {
  kind: string;
  label: string;
  reason: string;
  capacityFactor: number;
}

interface Data {
  trajectory: { points: Point[]; deltas: Delta[]; matchCurve: Array<{ at: string; score: number }> };
  milestones: Array<{ kind: string; title: string; detail: string; at: string }>;
  thisWeek: {
    weekStart: string;
    tasksTotal: number;
    tasksDone: number;
    completion: number;
    estHours: number;
    actualHours: number;
    checkinDays: number;
    checkinMinutes: number;
    scenarioRuns: number;
    moodCounts: Record<string, number>;
  };
  projectedAdjustment: Adjustment;
  history: Array<{
    weekStart: string;
    completion: number;
    hours: number;
    summary: string | null;
    skillDelta: Record<string, number>;
    adjustment: Adjustment | null;
  }>;
}

interface Review {
  summary: string;
  highlight: string;
  concern: string;
  adjustment: Adjustment;
  degraded: boolean;
}

const MOOD_LABELS: Record<string, string> = {
  great: "状态很好",
  ok: "还行",
  tired: "有点累",
  stuck: "卡住了",
  anxious: "有点焦虑",
};

export default function GrowthPage() {
  const router = useRouter();
  const [data, setData] = useState<Data | null>(null);
  const [review, setReview] = useState<Review | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    fetch("/api/review")
      .then((r) => (r.status === 401 ? null : r.json()))
      .then((d) => {
        if (!d) {
          router.replace("/");
          return;
        }
        setData(d);
      })
      .catch(() => setError("加载失败"));
  }, [router]);

  useEffect(() => {
    load();
  }, [load]);

  async function generate() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/review", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      const d = await res.json();
      if (!res.ok || !d.ok) throw new Error(d.error ?? "生成失败");
      setReview({
        summary: d.summary,
        highlight: d.highlight,
        concern: d.concern,
        adjustment: d.adjustment,
        degraded: d.degraded,
      });
      load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "生成失败");
    } finally {
      setBusy(false);
    }
  }

  if (error && !data) return <div className="p-6"><Empty title={error} /></div>;
  if (!data) {
    return (
      <div className="flex h-64 items-center justify-center gap-2 text-ink-3">
        <Spinner />
        <span className="text-sm">加载轨迹</span>
      </div>
    );
  }

  const points = data.trajectory.points;
  const first = points[0];
  const last = points[points.length - 1];
  const hasHistory = points.length >= 2;

  const series = hasHistory
    ? [
        { name: `${first.label}（起点）`, data: first.radar, color: "#6b7896", dashed: true },
        { name: "当前", data: last.radar, color: "#2dd4bf" },
      ]
    : [{ name: "当前", data: last.radar, color: "#2dd4bf" }];

  return (
    <div className="mx-auto w-full max-w-6xl px-5 py-6">
      <header className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-ink">成长轨迹</h1>
          <p className="mt-1 text-sm text-ink-2">
            数据本地计算，大模型只负责把数字讲成人话
          </p>
        </div>
        <Button onClick={generate} disabled={busy}>
          {busy ? <Spinner /> : null}
          生成本周复盘
        </Button>
      </header>

      {error ? (
        <p className="mb-4 text-sm text-danger" role="alert">
          {error}
        </p>
      ) : null}

      {/* 本周复盘结果 */}
      {review ? (
        <Card className="mb-5">
          <CardHeader
            title="本周复盘"
            loop="feedback"
            aside={review.degraded ? <Tag tone="warn">降级模式</Tag> : null}
          />
          <CardBody className="space-y-3">
            <p className="text-sm leading-relaxed text-ink-2">{review.summary}</p>
            <div className="grid gap-3 sm:grid-cols-2">
              {review.highlight && review.highlight !== "—" ? (
                <div className="rounded-lg border border-ok/25 bg-ok/8 px-3 py-2">
                  <p className="text-[11px] text-ok">值得肯定</p>
                  <p className="mt-0.5 text-xs leading-relaxed text-ink-2">
                    {review.highlight}
                  </p>
                </div>
              ) : null}
              {review.concern && review.concern !== "—" ? (
                <div className="rounded-lg border border-accent/25 bg-accent/8 px-3 py-2">
                  <p className="text-[11px] text-accent">值得注意</p>
                  <p className="mt-0.5 text-xs leading-relaxed text-ink-2">
                    {review.concern}
                  </p>
                </div>
              ) : null}
            </div>
            <div className="rounded-lg border border-brand/25 bg-brand/8 px-3 py-2.5">
              <p className="text-xs font-medium text-brand">
                难度自适应：{review.adjustment.label}
              </p>
              <p className="mt-1 text-[11px] leading-relaxed text-ink-2">
                {review.adjustment.reason}
              </p>
              <p className="mt-1 text-[10px] text-ink-3">
                这个调整会真的生效——周计划生成器与复盘用的是同一套阈值
              </p>
            </div>
          </CardBody>
        </Card>
      ) : null}

      <div className="grid gap-5 lg:grid-cols-5">
        {/* 雷达图今昔对比 */}
        <Card className="lg:col-span-3">
          <CardHeader
            title="能力今昔对比"
            subtitle={
              hasHistory
                ? `虚线是「${first.label}」时的状态，实线是现在`
                : "还没有历史快照。生成一次周复盘后就有对比基线了"
            }
            loop="feedback"
          />
          <CardBody>
            <RadarChart series={series} height={340} />
            <div className="mt-2 flex items-center justify-between text-xs">
              <span className="text-ink-3">
                综合能力分
                {hasHistory ? (
                  <>
                    <span className="ml-1.5 font-mono text-ink-3">{first.overall}</span>
                    <span className="mx-1 text-ink-3">→</span>
                    <span className="font-mono text-brand">{last.overall}</span>
                    {last.overall !== first.overall ? (
                      <span
                        className="ml-1.5 font-mono"
                        style={{
                          color:
                            last.overall > first.overall
                              ? "var(--color-ok)"
                              : "var(--color-danger)",
                        }}
                      >
                        {last.overall > first.overall ? "+" : ""}
                        {last.overall - first.overall}
                      </span>
                    ) : null}
                  </>
                ) : (
                  <span className="ml-1.5 font-mono text-brand">{last.overall}</span>
                )}
              </span>
              <span className="text-ink-3">{points.length} 个数据点</span>
            </div>
          </CardBody>
        </Card>

        {/* 维度变化 */}
        <Card className="lg:col-span-2">
          <CardHeader title="哪些维度动了" loop="feedback" />
          <CardBody>
            {data.trajectory.deltas.length === 0 ? (
              <Empty
                title="还没有变化数据"
                hint="完成任务、做场景训练、更新技能自评都会让雷达图变化"
              />
            ) : (
              <div className="space-y-3">
                {data.trajectory.deltas.map((d) => (
                  <div key={d.dimension}>
                    <div className="mb-1 flex items-baseline justify-between gap-2">
                      <span
                        className="text-sm"
                        style={{ color: DIMENSION_MAP[d.dimension]?.color }}
                      >
                        {d.label}
                      </span>
                      <span className="shrink-0 font-mono text-xs">
                        <span className="text-ink-3">{d.from}</span>
                        <span className="mx-1 text-ink-3">→</span>
                        <span className="text-ink-2">{d.to}</span>
                        <span
                          className="ml-1.5"
                          style={{
                            color:
                              d.delta > 0 ? "var(--color-ok)" : "var(--color-danger)",
                          }}
                        >
                          {d.delta > 0 ? "+" : ""}
                          {d.delta}
                        </span>
                      </span>
                    </div>
                    <Progress
                      value={d.to}
                      color={DIMENSION_MAP[d.dimension]?.color}
                    />
                  </div>
                ))}
              </div>
            )}
          </CardBody>
        </Card>
      </div>

      {/* 本周数据 */}
      <Card className="mt-5">
        <CardHeader
          title="本周数据"
          subtitle={`${data.thisWeek.weekStart} 起`}
          loop="feedback"
          aside={
            <Tag
              tone={
                data.projectedAdjustment.kind === "load_down"
                  ? "warn"
                  : data.projectedAdjustment.kind === "load_up"
                    ? "ok"
                    : "neutral"
              }
            >
              {data.projectedAdjustment.label}
            </Tag>
          }
        />
        <CardBody>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            {[
              {
                label: "任务完成",
                value: `${data.thisWeek.tasksDone}/${data.thisWeek.tasksTotal}`,
                pct: data.thisWeek.completion * 100,
                color: "var(--color-brand)",
              },
              {
                label: "实际工时",
                value: `${data.thisWeek.actualHours}h`,
                pct: data.thisWeek.estHours
                  ? (data.thisWeek.actualHours / data.thisWeek.estHours) * 100
                  : 0,
                color: "var(--color-accent)",
              },
              {
                label: "打卡天数",
                value: `${data.thisWeek.checkinDays}/7`,
                pct: (data.thisWeek.checkinDays / 7) * 100,
                color: "var(--color-ok)",
              },
              {
                label: "打卡时长",
                value: `${Math.round((data.thisWeek.checkinMinutes / 60) * 10) / 10}h`,
                pct: Math.min(100, (data.thisWeek.checkinMinutes / 600) * 100),
                color: "var(--color-info)",
              },
              {
                label: "场景训练",
                value: `${data.thisWeek.scenarioRuns} 次`,
                pct: Math.min(100, data.thisWeek.scenarioRuns * 33),
                color: "var(--color-violet)",
              },
            ].map((m) => (
              <div
                key={m.label}
                className="rounded-lg border border-border bg-surface-2/30 px-3 py-2"
              >
                <p className="text-[11px] text-ink-3">{m.label}</p>
                <p className="mt-0.5 font-mono text-lg" style={{ color: m.color }}>
                  {m.value}
                </p>
                <div className="mt-1.5">
                  <Progress value={m.pct} color={m.color} />
                </div>
              </div>
            ))}
          </div>

          {Object.keys(data.thisWeek.moodCounts).length > 0 ? (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <span className="text-[11px] text-ink-3">本周情绪：</span>
              {Object.entries(data.thisWeek.moodCounts).map(([mood, n]) => (
                <Tag
                  key={mood}
                  tone={mood === "stuck" || mood === "anxious" ? "warn" : "neutral"}
                >
                  {MOOD_LABELS[mood] ?? mood} ×{n}
                </Tag>
              ))}
            </div>
          ) : null}

          <p className="mt-3 rounded-lg border border-border bg-canvas/40 px-3 py-2 text-[11px] leading-relaxed text-ink-3">
            {data.projectedAdjustment.reason}
          </p>
        </CardBody>
      </Card>

      <div className="mt-5 grid gap-5 lg:grid-cols-2">
        {/* 里程碑 */}
        <Card>
          <CardHeader title="里程碑时间线" loop="feedback" />
          <CardBody>
            {data.milestones.length === 0 ? (
              <Empty title="还没有里程碑" hint="完成学习单元或场景训练后会记录在这里" />
            ) : (
              <div className="space-y-2">
                {data.milestones.slice(0, 12).map((m, i) => (
                  <div key={i} className="flex gap-2.5">
                    <div className="flex flex-col items-center">
                      <div
                        className="mt-1.5 size-2 shrink-0 rounded-full"
                        style={{
                          background:
                            m.kind === "unit"
                              ? "var(--color-ok)"
                              : m.kind === "scenario"
                                ? "var(--color-violet)"
                                : "var(--color-brand)",
                        }}
                      />
                      {i < Math.min(11, data.milestones.length - 1) ? (
                        <div className="mt-1 w-px flex-1 bg-border" />
                      ) : null}
                    </div>
                    <div className="min-w-0 flex-1 pb-2">
                      <p className="text-sm text-ink-2">{m.title}</p>
                      <p className="text-[11px] text-ink-3">
                        {m.detail} · {new Date(m.at).toLocaleDateString("zh-CN")}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardBody>
        </Card>

        {/* 历史复盘 */}
        <Card>
          <CardHeader title="历史周复盘" loop="feedback" />
          <CardBody>
            {data.history.length === 0 ? (
              <Empty title="还没有复盘记录" hint="每周生成一次，积累起来能看到长期趋势" />
            ) : (
              <div className="space-y-3">
                {data.history.map((h) => (
                  <div
                    key={h.weekStart}
                    className="rounded-lg border border-border bg-surface-2/30 px-3 py-2"
                  >
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-xs text-ink-2">{h.weekStart} 起</span>
                      <span className="shrink-0 font-mono text-[11px] text-ink-3">
                        完成 {Math.round(h.completion * 100)}% · {h.hours}h
                      </span>
                    </div>
                    {h.summary ? (
                      <p className="mt-1 text-[11px] leading-relaxed text-ink-3">
                        {h.summary}
                      </p>
                    ) : null}
                    {h.adjustment ? (
                      <Tag
                        tone={
                          h.adjustment.kind === "load_down"
                            ? "warn"
                            : h.adjustment.kind === "load_up"
                              ? "ok"
                              : "neutral"
                        }
                      >
                        {h.adjustment.label}
                      </Tag>
                    ) : null}
                  </div>
                ))}
              </div>
            )}
          </CardBody>
        </Card>
      </div>

      <div className="mt-5 flex flex-wrap gap-3">
        <Link href="/tasks">
          <Button variant="outline">去任务看板</Button>
        </Link>
        <Link href="/scenarios">
          <Button variant="outline">做一次场景训练</Button>
        </Link>
      </div>
    </div>
  );
}
