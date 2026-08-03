"use client";

/**
 * 职业路径页
 *
 * 三件事要在界面上说清楚：
 *   1. 结构和数字来自知识图谱，大模型只写文字 —— 这是可信度的来源
 *   2. 每个任务都有可判定完成的验收标准，不是「掌握 XX」
 *   3. 任何节点可改，改完只重算受影响的部分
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
  cx,
} from "@/components/ui/primitives";
import {
  PhaseTimeline,
  ResourceBadge,
  type PhaseView,
} from "@/components/path/timeline";

interface PathData {
  path: {
    id: string;
    version: number;
    title: string;
    horizonYears: number;
    narrative: string;
    rationale: Record<string, string[]>;
    changeReason: string | null;
    createdAt: string;
    phases: PhaseView[];
  } | null;
  versions: Array<{
    id: string;
    version: number;
    title: string;
    isActive: boolean;
    changeReason: string | null;
    createdAt: string;
  }>;
  targetRoleId: string | null;
  currentRole: {
    roleId: string | null;
    roleName: string | null;
    confidence: number;
    basis: string;
  };
  preview: Array<{
    roleNames: string[];
    totalMonths: number;
    avgDifficulty: number;
    score: number;
    reasons: string[];
  }>;
  roles: Array<{ id: string; name: string; family: string }>;
}

export default function PathPage() {
  const router = useRouter();
  const [data, setData] = useState<PathData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [generating, setGenerating] = useState(false);
  const [activePhase, setActivePhase] = useState<string | null>(null);
  const [showRationale, setShowRationale] = useState(false);
  const [showVersions, setShowVersions] = useState(false);
  const [notice, setNotice] = useState<string[] | null>(null);
  const [degraded, setDegraded] = useState(false);

  /**
   * load 不能依赖 activePhase
   *
   * 原来 useCallback 的依赖里有 activePhase，而 useEffect 依赖 load，
   * 于是 activePhase 一变 → load 换身份 → effect 重跑 → 重新拉整条路径。
   * 结果是「点一下阶段标签就发一次网络请求」，挂载时还会多拉一次。
   * 用函数式更新读取上一个值，依赖里就不需要它了。
   */
  const load = useCallback(() => {
    fetch("/api/path")
      .then((r) => (r.status === 401 ? null : r.json()))
      .then((d) => {
        if (!d) {
          router.replace("/");
          return;
        }
        setData(d);
        const first = d.path?.phases?.[0]?.id;
        if (first) {
          // 已选中的阶段不覆盖，否则刷新后会跳回第一个阶段
          setActivePhase((prev) => prev ?? first);
        }
      })
      .catch(() => setError("加载失败"));
  }, [router]);

  useEffect(() => {
    load();
  }, [load]);

  async function generate(changeReason?: string) {
    setGenerating(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/path", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(changeReason ? { changeReason } : {}),
      });
      const d = await res.json();
      if (!res.ok || !d.ok) throw new Error(d.error ?? "生成失败");
      setDegraded(d.meta?.degraded ?? false);
      setActivePhase(d.phases?.[0]?.id ?? null);
      load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "生成失败");
    } finally {
      setGenerating(false);
    }
  }

  async function replan(body: Record<string, unknown>) {
    setError(null);
    try {
      const res = await fetch("/api/path/replan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const d = await res.json();
      if (!res.ok || !d.ok) throw new Error(d.error ?? "调整失败");
      setNotice(d.affected ?? []);
      load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "调整失败");
    }
  }

  async function activate(pathId: string) {
    const res = await fetch("/api/path/activate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pathId }),
    });
    const d = await res.json();
    if (d.ok) {
      setNotice([`已切换到版本 v${d.activated.version}`]);
      setActivePhase(null);
      load();
    }
  }

  if (error && !data) return <div className="p-6"><Empty title={error} /></div>;
  if (!data) {
    return (
      <div className="flex h-64 items-center justify-center gap-2 text-ink-3">
        <Spinner />
        <span className="text-sm">加载路径</span>
      </div>
    );
  }

  // ── 还没生成路径 ────────────────────────────────────────
  if (!data.path) {
    return (
      <div className="mx-auto w-full max-w-3xl px-5 py-8">
        <h1 className="text-xl font-bold text-ink">职业路径</h1>
        {!data.targetRoleId ? (
          <Card className="mt-5">
            <CardBody>
              <Empty
                title="还没设定目标岗位"
                hint="没有目标就没有终点，路径无法规划"
                action={
                  <Link href="/onboarding">
                    <Button>去设定目标</Button>
                  </Link>
                }
              />
            </CardBody>
          </Card>
        ) : (
          <>
            <Card className="mt-5">
              <CardHeader
                title="系统打算怎么规划"
                subtitle="这些路线来自知识图谱的真实转岗关系，不是模型编的。生成时大模型只负责写文字，结构与数字由图谱确定"
                loop="decide"
              />
              <CardBody>
                <div className="mb-4 rounded-lg border border-border bg-surface-2/40 px-3 py-2.5">
                  <p className="text-xs text-ink-2">
                    当前位置推断：
                    <strong className="text-ink">
                      {data.currentRole.roleName ?? "无法推断"}
                    </strong>
                    {data.currentRole.confidence > 0 ? (
                      <span className="ml-1.5 text-ink-3">
                        置信度 {Math.round(data.currentRole.confidence * 100)}%
                      </span>
                    ) : null}
                  </p>
                  <p className="mt-1 text-[11px] leading-relaxed text-ink-3">
                    {data.currentRole.basis}
                  </p>
                </div>

                {data.preview.length === 0 ? (
                  <Empty
                    title="图谱中暂无可达路线"
                    hint="生成时会退化为「直接补齐目标岗位技能要求」"
                  />
                ) : (
                  <div className="space-y-3">
                    {data.preview.map((r, i) => (
                      <div
                        key={i}
                        className={cx(
                          "rounded-lg border px-3 py-2.5",
                          i === 0
                            ? "border-brand/40 bg-brand/8"
                            : "border-border bg-surface-2/30"
                        )}
                      >
                        <div className="flex flex-wrap items-baseline justify-between gap-2">
                          <span className="text-sm text-ink">
                            {r.roleNames.join(" → ")}
                          </span>
                          <span className="shrink-0 font-mono text-xs text-ink-3">
                            {r.totalMonths} 个月 · 难度 {r.avgDifficulty}
                          </span>
                        </div>
                        {i === 0 ? (
                          <Tag tone="brand">系统推荐</Tag>
                        ) : null}
                        <ul className="mt-1.5 space-y-0.5">
                          {r.reasons.slice(0, 3).map((reason, j) => (
                            <li key={j} className="text-[11px] text-ink-3">
                              · {reason}
                            </li>
                          ))}
                        </ul>
                      </div>
                    ))}
                  </div>
                )}
              </CardBody>
            </Card>

            {error ? (
              <p className="mt-3 text-sm text-danger" role="alert">
                {error}
              </p>
            ) : null}

            <Button
              className="mt-5 w-full"
              onClick={() => generate()}
              disabled={generating}
            >
              {generating ? <Spinner /> : null}
              {generating ? "生成中，约需 10 秒" : "生成我的职业路径"}
            </Button>
          </>
        )}
      </div>
    );
  }

  // ── 已有路径 ────────────────────────────────────────────
  const path = data.path;
  const phase = path.phases.find((p) => p.id === activePhase) ?? path.phases[0];
  const allUnits = path.phases.flatMap((p) => p.units);
  const doneUnits = allUnits.filter((u) => u.status === "done").length;
  const totalHours = allUnits
    .filter((u) => u.status !== "skipped")
    .reduce((s, u) => s + u.estHours, 0);

  return (
    <div className="mx-auto w-full max-w-6xl px-5 py-6">
      <header className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-bold text-ink">{path.title}</h1>
            <Tag tone="brand">v{path.version}</Tag>
            {degraded ? <Tag tone="warn">降级模式生成</Tag> : null}
          </div>
          <p className="mt-2 max-w-3xl text-sm leading-relaxed text-ink-2">
            {path.narrative}
          </p>
        </div>
        <div className="flex shrink-0 gap-2">
          <Button variant="outline" onClick={() => setShowVersions((v) => !v)}>
            版本 ({data.versions.length})
          </Button>
          <Button onClick={() => generate("用户手动重新生成")} disabled={generating}>
            {generating ? <Spinner /> : null}
            重新生成
          </Button>
        </div>
      </header>

      {notice ? (
        <div className="mb-4 rounded-lg border border-ok/30 bg-ok/8 px-3 py-2">
          {notice.map((n, i) => (
            <p key={i} className="text-xs text-ok">
              {n}
            </p>
          ))}
        </div>
      ) : null}
      {error ? (
        <p className="mb-4 text-sm text-danger" role="alert">
          {error}
        </p>
      ) : null}

      {showVersions ? (
        <Card className="mb-5">
          <CardHeader
            title="版本历史"
            subtitle="不删除任何版本。改完想改回来，直接切换即可"
            loop="decide"
          />
          <CardBody>
            <div className="space-y-2">
              {data.versions.map((v) => (
                <div
                  key={v.id}
                  className={cx(
                    "flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2",
                    v.isActive
                      ? "border-brand/40 bg-brand/8"
                      : "border-border bg-surface-2/30"
                  )}
                >
                  <div className="min-w-0">
                    <p className="text-sm text-ink-2">
                      v{v.version} · {v.title}
                    </p>
                    <p className="text-[11px] text-ink-3">
                      {new Date(v.createdAt).toLocaleString("zh-CN")}
                      {v.changeReason ? ` · ${v.changeReason}` : ""}
                    </p>
                  </div>
                  {v.isActive ? (
                    <Tag tone="brand">当前</Tag>
                  ) : (
                    <Button size="sm" variant="outline" onClick={() => activate(v.id)}>
                      切换到此版本
                    </Button>
                  )}
                </div>
              ))}
            </div>
          </CardBody>
        </Card>
      ) : null}

      {/* 概览指标 */}
      <div className="mb-5 grid gap-3 sm:grid-cols-4">
        <Card className="px-4 py-3">
          <p className="text-xs text-ink-3">规划年限</p>
          <p className="mt-1 font-mono text-2xl font-semibold text-brand">
            {path.horizonYears}
            <span className="text-sm"> 年</span>
          </p>
        </Card>
        <Card className="px-4 py-3">
          <p className="text-xs text-ink-3">阶段数</p>
          <p className="mt-1 font-mono text-2xl font-semibold text-info">
            {path.phases.length}
          </p>
        </Card>
        <Card className="px-4 py-3">
          <p className="text-xs text-ink-3">学习单元</p>
          <p className="mt-1 font-mono text-2xl font-semibold text-violet">
            {doneUnits}
            <span className="text-sm text-ink-3">/{allUnits.length}</span>
          </p>
          <div className="mt-2">
            <Progress
              value={allUnits.length ? (doneUnits / allUnits.length) * 100 : 0}
              color="var(--color-violet)"
            />
          </div>
        </Card>
        <Card className="px-4 py-3">
          <p className="text-xs text-ink-3">预估总投入</p>
          <p className="mt-1 font-mono text-2xl font-semibold text-accent">
            {Math.round(totalHours)}
            <span className="text-sm"> 小时</span>
          </p>
        </Card>
      </div>

      {/* 时间线 */}
      <Card className="mb-5">
        <CardHeader
          title="阶段时间线"
          subtitle="点击任一阶段查看学习单元。时长由「技能差距工时 ÷ 你的可投入时间」算出，不是拍脑袋定的"
          loop="decide"
          aside={
            <button
              onClick={() => setShowRationale((v) => !v)}
              className="text-xs text-brand hover:underline"
            >
              {showRationale ? "收起依据" : "查看生成依据"}
            </button>
          }
        />
        <CardBody>
          <PhaseTimeline
            phases={path.phases}
            activeId={activePhase}
            onSelect={setActivePhase}
          />

          {showRationale ? (
            <div className="mt-4 space-y-3 rounded-lg border border-border bg-surface-2/30 p-3">
              {Object.entries({
                profileFields: "用了画像的这些字段",
                graphFacts: "图谱提供的转岗事实",
                constraints: "你的约束条件",
                routeReasons: "选这条路线的原因",
              }).map(([key, label]) => {
                const items = path.rationale[key] ?? [];
                if (items.length === 0) return null;
                return (
                  <div key={key}>
                    <p className="text-[11px] font-medium text-ink-2">{label}</p>
                    <ul className="mt-1 space-y-0.5">
                      {items.map((it, i) => (
                        <li key={i} className="text-[11px] leading-relaxed text-ink-3">
                          · {it}
                        </li>
                      ))}
                    </ul>
                  </div>
                );
              })}
            </div>
          ) : null}
        </CardBody>
      </Card>

      {/* 选中阶段详情 */}
      {phase ? (
        <Card>
          <CardHeader
            title={`${phase.seq}. ${phase.title}`}
            subtitle={phase.goal}
            loop="generate"
            aside={
              <div className="flex items-center gap-1.5">
                <Tag>
                  第 {phase.startMonth}-{phase.endMonth} 月
                </Tag>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() =>
                    replan({
                      action: "adjust_phase",
                      phaseId: phase.id,
                      newEndMonth: phase.endMonth + 3,
                    })
                  }
                  title="本阶段延长 3 个月，后续阶段自动顺延"
                >
                  +3 月
                </Button>
              </div>
            }
          />
          <CardBody>
            {/* 里程碑 */}
            {phase.milestones.length > 0 ? (
              <div className="mb-4">
                <p className="mb-2 text-xs font-medium text-ink-2">
                  里程碑（可判定完成）
                </p>
                <div className="space-y-2">
                  {phase.milestones.map((m, i) => (
                    <div
                      key={i}
                      className="rounded-lg border border-accent/25 bg-accent/8 px-3 py-2"
                    >
                      <p className="text-sm text-ink">{m.title}</p>
                      <p className="mt-0.5 text-[11px] text-accent">
                        验收标准：{m.metric}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}

            {/* 学习单元 */}
            <p className="mb-2 text-xs font-medium text-ink-2">
              学习单元（{phase.units.length} 个）
            </p>
            <div className="space-y-3">
              {phase.units.map((u) => (
                <div
                  key={u.id}
                  className={cx(
                    "rounded-lg border px-3 py-2.5",
                    u.status === "skipped"
                      ? "border-border/50 bg-surface-2/20 opacity-55"
                      : u.status === "done"
                        ? "border-ok/30 bg-ok/8"
                        : "border-border bg-surface-2/30"
                  )}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm text-ink">
                        {u.title}
                        {u.status === "skipped" ? (
                          <span className="ml-2 text-[11px] text-ink-3">已跳过</span>
                        ) : null}
                      </p>
                      <p className="mt-0.5 text-[11px] text-ink-3">{u.objective}</p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <span className="font-mono text-xs text-ink-3">
                        {u.estHours}h
                      </span>
                      {u.status === "pending" ? (
                        <button
                          onClick={() =>
                            replan({ action: "skip_unit", unitId: u.id })
                          }
                          className="text-[11px] text-ink-3 hover:text-accent"
                          title="已掌握或不需要，跳过后会重算阶段时长"
                        >
                          跳过
                        </button>
                      ) : null}
                    </div>
                  </div>

                  {u.resources.length > 0 ? (
                    <div className="mt-2 space-y-1 border-t border-border/50 pt-2">
                      {u.resources.map((r, i) => (
                        <ResourceBadge key={i} resource={r} />
                      ))}
                    </div>
                  ) : (
                    <p className="mt-2 text-[11px] text-ink-3">
                      暂无匹配资源（可能因预算限制过滤了付费内容）
                    </p>
                  )}
                </div>
              ))}
            </div>
          </CardBody>
        </Card>
      ) : null}

      <div className="mt-5 flex flex-wrap gap-3">
        <Link href="/tasks">
          <Button>把这些单元拆成本周任务</Button>
        </Link>
        <Link href="/trends">
          <Button variant="outline">回看趋势依据</Button>
        </Link>
      </div>
    </div>
  );
}
