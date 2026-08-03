"use client";

/**
 * 场景训练
 *
 * 三个状态：选场景 → 对话中 → 看报告。
 * 报告里的逐句反馈会引用你的原话并给改写版本，
 * 评分回写雷达图后会显示具体变化了多少。
 */
import { useCallback, useEffect, useRef, useState } from "react";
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
import { TextArea } from "@/components/ui/form";
import { DIMENSION_MAP, type DimensionKey } from "@/lib/domain/dimensions";

interface ScenarioCard {
  key: string;
  title: string;
  icon: string;
  tagline: string;
  why: string;
  difficulty: number;
  maxTurns: number;
  briefing: string;
  objective: string;
  counterpartRole: string;
  dimensions: Array<{ key: string; label: string; desc: string; mapsTo: string }>;
  attempts: number;
  bestScore: number | null;
  lastScore: number | null;
  activeRunId: string | null;
}

interface TranscriptTurn {
  role: "counterpart" | "user";
  content: string;
  at: string;
}

interface RunState {
  id: string;
  scenarioKey: string;
  status: string;
  transcript: TranscriptTurn[];
  turnCount: number;
  maxTurns: number;
  scores: Record<string, number> | null;
  feedback: Feedback | null;
}

interface Feedback {
  summary: string;
  strengths: string[];
  perTurn: Array<{ turn: number; quote: string; issue: string; rewrite: string }>;
  nextSuggestion: string;
  radarDelta: Record<string, number>;
}

export default function ScenariosPage() {
  const router = useRouter();
  const [cards, setCards] = useState<ScenarioCard[]>([]);
  const [history, setHistory] = useState<
    Array<{ id: string; scenarioKey: string; status: string; avgScore: number | null; createdAt: string }>
  >([]);
  const [run, setRun] = useState<RunState | null>(null);
  const [report, setReport] = useState<{
    scores: Record<string, number>;
    feedback: Feedback;
    degraded: boolean;
  } | null>(null);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [expandedWhy, setExpandedWhy] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  const load = useCallback(() => {
    fetch("/api/scenarios")
      .then((r) => (r.status === 401 ? null : r.json()))
      .then((d) => {
        if (!d) {
          router.replace("/");
          return;
        }
        setCards(d.scenarios ?? []);
        setHistory(d.history ?? []);
      })
      .catch(() => setError("加载失败"));
  }, [router]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [run?.transcript.length]);

  async function post(body: Record<string, unknown>) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/scenarios", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const d = await res.json();
      if (!res.ok || !d.ok) throw new Error(d.error ?? "操作失败");
      return d;
    } catch (e) {
      setError(e instanceof Error ? e.message : "操作失败");
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function start(key: string) {
    const d = await post({ action: "start", scenarioKey: key });
    if (d) {
      setRun(d.state);
      setReport(null);
      setDraft("");
    }
  }

  async function send() {
    if (!run || !draft.trim()) return;
    const text = draft.trim();
    setDraft("");
    const d = await post({ action: "turn", runId: run.id, message: text });
    if (!d) {
      setDraft(text); // 失败把输入还回去，别让用户重打
      return;
    }
    setRun(d.state);
    if (d.shouldScore) {
      const s = await post({ action: "score", runId: run.id });
      if (s) {
        setReport({ scores: s.scores, feedback: s.feedback, degraded: s.degraded });
        load();
      }
    }
  }

  async function abandon() {
    if (!run) return;
    await post({ action: "abandon", runId: run.id });
    setRun(null);
    setReport(null);
    load();
  }

  const activeScenario = run ? cards.find((c) => c.key === run.scenarioKey) : null;

  // ── 报告 ────────────────────────────────────────────────
  if (report && activeScenario) {
    const values = Object.values(report.scores);
    const avg = Math.round(values.reduce((a, b) => a + b, 0) / values.length);

    return (
      <div className="mx-auto w-full max-w-4xl px-5 py-6">
        <button
          onClick={() => {
            setRun(null);
            setReport(null);
          }}
          className="text-sm text-ink-3 hover:text-ink"
        >
          ← 返回场景列表
        </button>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          <h1 className="text-xl font-bold text-ink">
            {activeScenario.icon} {activeScenario.title} · 训练报告
          </h1>
          {report.degraded ? <Tag tone="warn">降级模式</Tag> : null}
        </div>

        <div className="mt-5 grid gap-5 lg:grid-cols-3">
          <Card className="lg:col-span-1">
            <CardHeader title="四维评分" loop="feedback" aside={<Tag tone={avg >= 70 ? "ok" : avg >= 50 ? "warn" : "danger"}>均分 {avg}</Tag>} />
            <CardBody className="space-y-3">
              {activeScenario.dimensions.map((d) => {
                const score = report.scores[d.key] ?? 0;
                return (
                  <div key={d.key}>
                    <div className="mb-1 flex items-baseline justify-between gap-2">
                      <span className="text-sm text-ink-2">{d.label}</span>
                      <span
                        className="shrink-0 font-mono text-xs"
                        style={{
                          color:
                            score >= 70
                              ? "var(--color-ok)"
                              : score >= 50
                                ? "var(--color-accent)"
                                : "var(--color-danger)",
                        }}
                      >
                        {score}
                      </span>
                    </div>
                    <Progress
                      value={score}
                      color={
                        score >= 70
                          ? "var(--color-ok)"
                          : score >= 50
                            ? "var(--color-accent)"
                            : "var(--color-danger)"
                      }
                    />
                    <p className="mt-0.5 text-[11px] text-ink-3">{d.desc}</p>
                  </div>
                );
              })}
            </CardBody>
          </Card>

          <Card className="lg:col-span-2">
            <CardHeader title="总体评价" loop="feedback" />
            <CardBody>
              <p className="text-sm leading-relaxed text-ink-2">
                {report.feedback.summary}
              </p>

              {report.feedback.strengths.length > 0 ? (
                <div className="mt-4">
                  <p className="mb-1.5 text-xs font-medium text-ok">做得好的地方</p>
                  <ul className="space-y-1">
                    {report.feedback.strengths.map((s, i) => (
                      <li key={i} className="text-xs leading-relaxed text-ink-2">
                        · {s}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}

              {Object.keys(report.feedback.radarDelta).length > 0 ? (
                <div className="mt-4 rounded-lg border border-brand/25 bg-brand/8 px-3 py-2.5">
                  <p className="text-xs font-medium text-brand">
                    这次训练已回写到你的能力雷达图
                  </p>
                  <div className="mt-1.5 flex flex-wrap gap-2">
                    {Object.entries(report.feedback.radarDelta).map(([dim, delta]) => (
                      <span key={dim} className="text-xs text-ink-2">
                        {DIMENSION_MAP[dim as DimensionKey]?.label ?? dim}
                        <span
                          className="ml-1 font-mono"
                          style={{
                            color:
                              delta > 0 ? "var(--color-ok)" : "var(--color-danger)",
                          }}
                        >
                          {delta > 0 ? "+" : ""}
                          {delta}
                        </span>
                      </span>
                    ))}
                  </div>
                  <p className="mt-1.5 text-[11px] leading-relaxed text-ink-3">
                    按 30% 权重与原有分数混合——一次表现不足以推翻长期积累，但应该有影响
                  </p>
                </div>
              ) : null}
            </CardBody>
          </Card>
        </div>

        {report.feedback.perTurn.length > 0 ? (
          <Card className="mt-5">
            <CardHeader
              title="逐句反馈"
              subtitle="引用你的原话，指出具体问题，并给出可直接用的改写版本"
              loop="feedback"
            />
            <CardBody className="space-y-4">
              {report.feedback.perTurn.map((t, i) => (
                <div key={i} className="rounded-lg border border-border bg-surface-2/30 p-3">
                  <div className="mb-2 border-l-2 border-ink-3 pl-2.5">
                    <p className="text-[11px] text-ink-3">你说</p>
                    <p className="text-sm leading-relaxed text-ink-2">{t.quote}</p>
                  </div>
                  <div className="mb-2 rounded bg-danger/8 px-2.5 py-1.5">
                    <p className="text-[11px] text-danger">问题</p>
                    <p className="text-xs leading-relaxed text-ink-2">{t.issue}</p>
                  </div>
                  <div className="rounded bg-ok/8 px-2.5 py-1.5">
                    <p className="text-[11px] text-ok">可以这样说</p>
                    <p className="text-xs leading-relaxed text-ink-2">{t.rewrite}</p>
                  </div>
                </div>
              ))}
            </CardBody>
          </Card>
        ) : null}

        <Card className="mt-5">
          <CardBody>
            <p className="text-xs font-medium text-accent">下次注意</p>
            <p className="mt-1 text-sm leading-relaxed text-ink-2">
              {report.feedback.nextSuggestion}
            </p>
          </CardBody>
        </Card>

        <div className="mt-5 flex flex-wrap gap-3">
          <Button onClick={() => start(activeScenario.key)} disabled={busy}>
            再练一次
          </Button>
          <Link href="/dashboard">
            <Button variant="outline">回面板看雷达图变化</Button>
          </Link>
        </div>
      </div>
    );
  }

  // ── 对话中 ──────────────────────────────────────────────
  if (run && activeScenario) {
    return (
      <div className="mx-auto w-full max-w-3xl px-5 py-6">
        <div className="flex items-center justify-between">
          <button onClick={abandon} className="text-sm text-ink-3 hover:text-ink">
            ← 放弃这一局
          </button>
          <Tag>
            第 {run.turnCount + 1} / {run.maxTurns} 轮
          </Tag>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          <h1 className="text-lg font-bold text-ink">
            {activeScenario.icon} {activeScenario.title}
          </h1>
        </div>

        <Card className="mt-4">
          <CardBody>
            <p className="text-xs font-medium text-ink-2">场景背景</p>
            <p className="mt-1 whitespace-pre-line text-xs leading-relaxed text-ink-3">
              {activeScenario.briefing}
            </p>
            <p className="mt-3 text-xs font-medium text-accent">你的目标</p>
            <p className="mt-1 text-xs leading-relaxed text-ink-2">
              {activeScenario.objective}
            </p>
          </CardBody>
        </Card>

        <div className="mt-4 space-y-3">
          {run.transcript.map((t, i) => (
            <div
              key={i}
              className={cx("flex", t.role === "user" ? "justify-end" : "justify-start")}
            >
              <div
                className={cx(
                  "max-w-[85%] rounded-xl px-3.5 py-2.5",
                  t.role === "user"
                    ? "bg-brand/15 text-ink"
                    : "border border-border bg-surface text-ink-2"
                )}
              >
                {t.role === "counterpart" ? (
                  <p className="mb-1 text-[11px] text-ink-3">
                    {activeScenario.counterpartRole}
                  </p>
                ) : null}
                <p className="whitespace-pre-line text-sm leading-relaxed">
                  {t.content}
                </p>
              </div>
            </div>
          ))}
          {busy ? (
            <div className="flex justify-start">
              <div className="flex items-center gap-2 rounded-xl border border-border bg-surface px-3.5 py-2.5 text-ink-3">
                <Spinner />
                <span className="text-xs">
                  {run.turnCount + 1 >= run.maxTurns ? "对话结束，正在评分" : "对方正在回复"}
                </span>
              </div>
            </div>
          ) : null}
          <div ref={bottomRef} />
        </div>

        {error ? (
          <p className="mt-3 text-sm text-danger" role="alert">
            {error}
          </p>
        ) : null}

        <div className="mt-4">
          <TextArea
            value={draft}
            onChange={setDraft}
            placeholder="输入你的回应…"
            rows={4}
            max={3000}
          />
          <div className="mt-2 flex items-center justify-between gap-2">
            <p className="text-[11px] text-ink-3">
              {run.turnCount + 1 >= run.maxTurns
                ? "这是最后一轮，发送后会给出评分报告"
                : `还有 ${run.maxTurns - run.turnCount} 轮`}
            </p>
            <Button onClick={send} disabled={busy || !draft.trim()}>
              {busy ? <Spinner /> : null}
              发送
            </Button>
          </div>
        </div>
      </div>
    );
  }

  // ── 场景列表 ────────────────────────────────────────────
  return (
    <div className="mx-auto w-full max-w-5xl px-5 py-6">
      <header className="mb-5">
        <h1 className="text-xl font-bold text-ink">场景训练</h1>
        <p className="mt-1 max-w-3xl text-sm leading-relaxed text-ink-2">
          大模型扮演对手角色与你多轮对话，结束后给四维评分、逐句反馈和改写示例。
          成绩会按 30% 权重回写到能力雷达图
        </p>
      </header>

      {error ? (
        <p className="mb-4 text-sm text-danger" role="alert">
          {error}
        </p>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2">
        {cards.length === 0
          ? Array.from({ length: 4 }).map((_, i) => (
              <Card key={i} className="h-52 animate-pulse" />
            ))
          : cards.map((c) => (
              <Card key={c.key} className="flex flex-col p-5">
                <div className="flex-1">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="font-semibold text-ink">
                        {c.icon} {c.title}
                      </h3>
                      <p className="mt-0.5 text-xs text-brand">{c.tagline}</p>
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-1">
                      <Tag tone={c.difficulty >= 3 ? "danger" : c.difficulty === 2 ? "warn" : "ok"}>
                        {"★".repeat(c.difficulty)}
                      </Tag>
                      <span className="text-[10px] text-ink-3">{c.maxTurns} 轮</span>
                    </div>
                  </div>

                  <button
                    onClick={() => setExpandedWhy(expandedWhy === c.key ? null : c.key)}
                    className="mt-3 text-left text-[11px] text-ink-3 hover:text-ink-2"
                  >
                    {expandedWhy === c.key ? "收起" : "为什么练这个 ▾"}
                  </button>
                  {expandedWhy === c.key ? (
                    <p className="mt-1.5 rounded-lg bg-surface-2/40 px-2.5 py-2 text-[11px] leading-relaxed text-ink-2">
                      {c.why}
                    </p>
                  ) : null}

                  <div className="mt-3 flex flex-wrap gap-1">
                    {c.dimensions.map((d) => (
                      <span
                        key={d.key}
                        title={`${d.desc} → 回写到「${DIMENSION_MAP[d.mapsTo as DimensionKey]?.label}」`}
                        className="rounded px-1.5 py-0.5 text-[10px]"
                        style={{
                          color: DIMENSION_MAP[d.mapsTo as DimensionKey]?.color,
                          background: `${DIMENSION_MAP[d.mapsTo as DimensionKey]?.color}14`,
                        }}
                      >
                        {d.label}
                      </span>
                    ))}
                  </div>

                  {c.attempts > 0 ? (
                    <p className="mt-3 text-[11px] text-ink-3">
                      已练 {c.attempts} 次 · 最高 {c.bestScore} 分 · 最近{" "}
                      {c.lastScore} 分
                    </p>
                  ) : null}
                </div>

                <Button
                  className="mt-4 w-full"
                  onClick={() => start(c.key)}
                  disabled={busy}
                >
                  {c.activeRunId ? "继续未完成的一局" : c.attempts > 0 ? "再练一次" : "开始训练"}
                </Button>
              </Card>
            ))}
      </div>

      {history.filter((h) => h.status === "scored").length > 0 ? (
        <Card className="mt-5">
          <CardHeader title="训练历史" loop="feedback" />
          <CardBody>
            <div className="space-y-1.5">
              {history
                .filter((h) => h.status === "scored")
                .slice(0, 10)
                .map((h) => {
                  const sc = cards.find((c) => c.key === h.scenarioKey);
                  return (
                    <div
                      key={h.id}
                      className="flex items-center justify-between gap-2 rounded-lg border border-border bg-surface-2/30 px-3 py-1.5"
                    >
                      <span className="text-xs text-ink-2">
                        {sc?.icon} {sc?.title ?? h.scenarioKey}
                      </span>
                      <span className="flex items-center gap-2 text-[11px] text-ink-3">
                        {new Date(h.createdAt).toLocaleDateString("zh-CN")}
                        <span
                          className="font-mono"
                          style={{
                            color:
                              (h.avgScore ?? 0) >= 70
                                ? "var(--color-ok)"
                                : "var(--color-accent)",
                          }}
                        >
                          {h.avgScore} 分
                        </span>
                      </span>
                    </div>
                  );
                })}
            </div>
          </CardBody>
        </Card>
      ) : (
        <Empty
          title="还没有训练记录"
          hint="选一个场景开始。每场 4-5 轮对话，大约 5 分钟"
        />
      )}
    </div>
  );
}
