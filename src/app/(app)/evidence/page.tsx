"use client";

/**
 * 成长证据链
 *
 * 这一页要解决的问题：完成任务只是勾选框，系统从不记录你做出了什么。
 * 而整套系统的论证前提是「不可替代性来自可证明的判断力与交付」。
 *
 * 两个刻意的设计：
 *   1. AI 只追问不代写。面试时被追问细节，AI 编的内容答不上第二层。
 *   2. 证据不改雷达图分数。自评是「我认为我会」，证据是「我能证明」，
 *      两者不是一回事。系统只把落差指出来。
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
import { Label, TextInput, TextArea, OptionGroup } from "@/components/ui/form";

interface Kind {
  key: string;
  label: string;
  hint: string;
  prompt: string;
}

interface EvidenceItem {
  id: string;
  title: string;
  kind: string;
  kindLabel: string;
  artifact: string;
  artifactUrl: string | null;
  judgment: string | null;
  setback: string | null;
  outcome: string | null;
  strength: number;
  happenedAt: string | null;
  createdAt: string;
  skills: Array<{ id: string; name: string; dimension: string }>;
  links: Array<{ targetType: string; targetId: string; label: string }>;
  completeness: number;
  missingParts: string[];
}

interface DimRow {
  dimension: string;
  label: string;
  color: string;
  selfScore: number;
  assessed: boolean;
  evidenceCount: number;
  topEvidence: Array<{ id: string; title: string; strength: number }>;
  gapWarning: string | null;
}

interface Data {
  kinds: Kind[];
  items: EvidenceItem[];
  byDimension: DimRow[];
  stats: {
    total: number;
    dimensionsCovered: number;
    dimensionsTotal: number;
    avgCompleteness: number;
    strongest: Array<{ id: string; title: string; kindLabel: string }>;
    gapWarnings: Array<{ label: string; warning: string }>;
  };
  awaitingEvidence: Array<{
    id: string;
    title: string;
    acceptance: string | null;
  }>;
  skills: Array<{
    id: string;
    name: string;
    dimension: string;
    dimensionLabel: string;
    evidenceCount: number;
  }>;
}

interface Probe {
  questions: Array<{ question: string; why: string }>;
  vagueSpots: Array<{ quote: string; issue: string }>;
  readinessLabel: string;
  readiness: string;
  notice: string;
  degraded: boolean;
}

const emptyDraft = {
  title: "",
  kind: "project",
  artifact: "",
  artifactUrl: "",
  judgment: "",
  setback: "",
  outcome: "",
  strength: 3,
  happenedAt: "",
  skillIds: [] as string[],
  linkTaskId: "",
};

export default function EvidencePage() {
  const router = useRouter();
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [draft, setDraft] = useState({ ...emptyDraft });
  const [probe, setProbe] = useState<Probe | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);

  const load = useCallback(() => {
    fetch("/api/evidence")
      .then((r) => (r.status === 401 ? null : r.json()))
      .then((d) => {
        if (!d) {
          router.replace("/");
          return;
        }
        if (!d.ok) throw new Error(d.error);
        setData(d);
      })
      .catch((e) => setError(e instanceof Error ? e.message : "加载失败"));
  }, [router]);

  useEffect(() => {
    load();
  }, [load]);

  async function post(body: Record<string, unknown>) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/evidence", {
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

  async function submit() {
    const d = await post({
      action: "create",
      title: draft.title.trim(),
      kind: draft.kind,
      artifact: draft.artifact.trim(),
      artifactUrl: draft.artifactUrl.trim() || undefined,
      judgment: draft.judgment.trim() || undefined,
      setback: draft.setback.trim() || undefined,
      outcome: draft.outcome.trim() || undefined,
      strength: draft.strength,
      happenedAt: draft.happenedAt || undefined,
      skillIds: draft.skillIds,
      links: draft.linkTaskId
        ? [{ targetType: "task", targetId: draft.linkTaskId }]
        : undefined,
    });
    if (d) {
      setDraft({ ...emptyDraft });
      setProbe(null);
      setShowForm(false);
      load();
    }
  }

  async function runProbe() {
    const combined = [draft.artifact, draft.judgment, draft.setback, draft.outcome]
      .filter(Boolean)
      .join("\n");
    if (combined.trim().length < 10) return;
    const d = await post({ action: "probe", kind: draft.kind, draft: combined });
    if (d) setProbe(d as unknown as Probe);
  }

  if (error && !data) return <div className="p-6"><Empty title={error} /></div>;
  if (!data) {
    return (
      <div className="flex h-64 items-center justify-center gap-2 text-ink-3">
        <Spinner />
        <span className="text-sm">加载证据链</span>
      </div>
    );
  }

  const kindDef = data.kinds.find((k) => k.key === draft.kind);
  const canSubmit =
    draft.title.trim().length >= 2 && draft.artifact.trim().length >= 10;

  return (
    <div className="mx-auto w-full max-w-6xl px-5 py-6">
      <header className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-ink">成长证据链</h1>
          <p className="mt-1 max-w-3xl text-sm leading-relaxed text-ink-2">
            完成任务只是勾选框，真正有用的是你做出了什么、当时怎么判断的。
            这些记录会汇成一份能力证据报告，面试前直接能用
          </p>
        </div>
        <Button onClick={() => setShowForm((v) => !v)}>
          {showForm ? "收起" : "+ 记一条证据"}
        </Button>
      </header>

      {error ? (
        <p className="mb-4 text-sm text-danger" role="alert">
          {error}
        </p>
      ) : null}

      {/* 概览 */}
      <div className="mb-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="px-4 py-3">
          <p className="text-xs text-ink-3">证据总数</p>
          <p className="mt-1 font-mono text-2xl font-semibold text-brand">
            {data.stats.total}
          </p>
        </Card>
        <Card className="px-4 py-3">
          <p className="text-xs text-ink-3">覆盖能力维度</p>
          <p className="mt-1 font-mono text-2xl font-semibold text-info">
            {data.stats.dimensionsCovered}
            <span className="text-sm text-ink-3">
              /{data.stats.dimensionsTotal}
            </span>
          </p>
        </Card>
        <Card className="px-4 py-3">
          <p className="text-xs text-ink-3">平均完整度</p>
          <p className="mt-1 font-mono text-2xl font-semibold text-accent">
            {Math.round(data.stats.avgCompleteness * 100)}%
          </p>
          <div className="mt-2">
            <Progress
              value={data.stats.avgCompleteness * 100}
              color="var(--color-accent)"
            />
          </div>
        </Card>
        <Card className="px-4 py-3">
          <p className="text-xs text-ink-3">待补证据的已完成任务</p>
          <p className="mt-1 font-mono text-2xl font-semibold text-violet">
            {data.awaitingEvidence.length}
          </p>
        </Card>
      </div>

      {/* 自评与证据的落差 —— 这一页最有价值的产出 */}
      {data.stats.gapWarnings.length > 0 ? (
        <Card className="mb-5">
          <CardHeader
            title="自评与证据的落差"
            subtitle="系统不会因为你写了证据就加分——自评是「我认为我会」，证据是「我能证明」。但落差本身值得知道"
            loop="feedback"
            aside={<Tag tone="warn">{data.stats.gapWarnings.length} 项</Tag>}
          />
          <CardBody className="space-y-2">
            {data.stats.gapWarnings.map((w) => (
              <div
                key={w.label}
                className="rounded-lg border border-accent/25 bg-accent/8 px-3 py-2"
              >
                <p className="text-xs font-medium text-accent">{w.label}</p>
                <p className="mt-0.5 text-xs leading-relaxed text-ink-2">
                  {w.warning}
                </p>
              </div>
            ))}
          </CardBody>
        </Card>
      ) : null}

      {/* 录入表单 */}
      {showForm ? (
        <Card className="mb-5">
          <CardHeader
            title="记一条证据"
            subtitle="AI 只会追问帮你想清楚，不会替你写。面试时被追问细节，AI 编的内容答不上第二层"
            loop="perceive"
          />
          <CardBody className="space-y-4">
            <div>
              <Label required hint="这条证据属于哪一类">
                类型
              </Label>
              <OptionGroup
                columns={3}
                value={draft.kind as never}
                onChange={(v) => setDraft({ ...draft, kind: v })}
                options={data.kinds.map((k) => ({
                  value: k.key as never,
                  label: k.label,
                  hint: k.hint,
                }))}
              />
            </div>

            <div>
              <Label required hint="一句话说明你做出了什么">
                标题
              </Label>
              <TextInput
                value={draft.title}
                onChange={(v) => setDraft({ ...draft, title: v })}
                placeholder="给团队笔记做了一个能问答的 RAG 应用"
                max={100}
              />
            </div>

            <div>
              <Label required hint={kindDef?.prompt}>
                产出物：做了什么、可验证的结果
              </Label>
              <TextArea
                value={draft.artifact}
                onChange={(v) => setDraft({ ...draft, artifact: v })}
                placeholder="具体到别人能复核的程度。避免「负责了」「优化了」这类无法验证的说法"
                rows={3}
                max={2000}
              />
            </div>

            <div>
              <Label hint="这一栏最能体现你的水平。面试官几乎一定会问「为什么这么选」">
                当时的取舍判断
              </Label>
              <TextArea
                value={draft.judgment}
                onChange={(v) => setDraft({ ...draft, judgment: v })}
                placeholder="当时有哪几个方案，你为什么排除了其他的，代价是什么"
                rows={3}
                max={2000}
              />
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <Label hint="面试里这题几乎必问">踩过的坑与改进</Label>
                <TextArea
                  value={draft.setback}
                  onChange={(v) => setDraft({ ...draft, setback: v })}
                  placeholder="哪一步错了，怎么发现的，现在会怎么改"
                  rows={2}
                  max={2000}
                />
              </div>
              <div>
                <Label hint="没有数字的结果在面试里几乎无法被采信">
                  可量化的结果
                </Label>
                <TextArea
                  value={draft.outcome}
                  onChange={(v) => setDraft({ ...draft, outcome: v })}
                  placeholder="P99 从 800ms 降到 120ms；12 名同事在用"
                  rows={2}
                  max={500}
                />
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-3">
              <div>
                <Label hint="仓库、文档或线上地址">可查证的链接</Label>
                <TextInput
                  value={draft.artifactUrl}
                  onChange={(v) => setDraft({ ...draft, artifactUrl: v })}
                  placeholder="https://"
                  max={500}
                />
              </div>
              <div>
                <Label hint="发生时间，不是录入时间">日期</Label>
                <TextInput
                  value={draft.happenedAt}
                  onChange={(v) => setDraft({ ...draft, happenedAt: v })}
                  placeholder="2026-06-20"
                  max={10}
                />
              </div>
              <div>
                <Label hint="1 到 5，用于报告里排序">自评说服力</Label>
                <OptionGroup
                  columns={5}
                  value={String(draft.strength) as never}
                  onChange={(v) => setDraft({ ...draft, strength: Number(v) })}
                  options={[1, 2, 3, 4, 5].map((n) => ({
                    value: String(n) as never,
                    label: String(n),
                  }))}
                />
              </div>
            </div>

            {data.awaitingEvidence.length > 0 ? (
              <div>
                <Label hint="挂到任务上形成「任务 → 产出 → 能力」的可追溯链">
                  关联已完成的任务（选填）
                </Label>
                <div className="flex flex-wrap gap-1.5">
                  {data.awaitingEvidence.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() =>
                        setDraft({
                          ...draft,
                          linkTaskId: draft.linkTaskId === t.id ? "" : t.id,
                        })
                      }
                      className={cx(
                        "rounded-md border px-2 py-1 text-[11px]",
                        draft.linkTaskId === t.id
                          ? "border-brand bg-brand/12 text-brand"
                          : "border-border text-ink-3 hover:text-ink-2"
                      )}
                    >
                      {t.title}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}

            <div>
              <Label hint="这条证据支撑哪些技能。没关联的话报告里不会出现在对应维度下">
                关联技能
              </Label>
              <div className="max-h-40 overflow-y-auto rounded-lg border border-border p-2">
                <div className="flex flex-wrap gap-1.5">
                  {data.skills.map((s) => {
                    const on = draft.skillIds.includes(s.id);
                    return (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() =>
                          setDraft({
                            ...draft,
                            skillIds: on
                              ? draft.skillIds.filter((x) => x !== s.id)
                              : [...draft.skillIds, s.id],
                          })
                        }
                        className={cx(
                          "rounded-md border px-2 py-1 text-[11px]",
                          on
                            ? "border-brand bg-brand/12 text-brand"
                            : "border-border text-ink-3 hover:text-ink-2"
                        )}
                        title={`${s.dimensionLabel} · 已有 ${s.evidenceCount} 条证据`}
                      >
                        {s.name}
                        {s.evidenceCount > 0 ? (
                          <span className="ml-1 text-ink-3">
                            {s.evidenceCount}
                          </span>
                        ) : null}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* AI 追问 */}
            {probe ? (
              <div className="rounded-lg border border-info/25 bg-info/8 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-medium text-info">
                    面试官视角检查：{probe.readinessLabel}
                  </span>
                  {probe.degraded ? <Tag tone="warn">降级模式</Tag> : null}
                </div>

                {probe.vagueSpots.length > 0 ? (
                  <div className="mt-2">
                    <p className="text-[11px] text-ink-3">无法验证的表述：</p>
                    <ul className="mt-1 space-y-1">
                      {probe.vagueSpots.map((v, i) => (
                        <li key={i} className="text-[11px] leading-relaxed text-ink-2">
                          <span className="text-danger">「{v.quote}」</span>
                          {v.issue}
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}

                <div className="mt-2">
                  <p className="text-[11px] text-ink-3">面试官会追问：</p>
                  <ul className="mt-1 space-y-1">
                    {probe.questions.map((q, i) => (
                      <li key={i} className="text-[11px] leading-relaxed text-ink-2">
                        · {q.question}
                        <span className="ml-1 text-ink-3">（{q.why}）</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <p className="mt-2 text-[11px] leading-relaxed text-ink-3">
                  {probe.notice}
                </p>
              </div>
            ) : null}

            <div className="flex flex-wrap gap-2">
              <Button onClick={submit} disabled={busy || !canSubmit}>
                {busy ? <Spinner /> : null}
                保存证据
              </Button>
              <Button
                variant="outline"
                onClick={runProbe}
                disabled={busy || draft.artifact.trim().length < 10}
              >
                让 AI 用面试官视角检查
              </Button>
              <Button
                variant="ghost"
                onClick={() => {
                  setDraft({ ...emptyDraft });
                  setProbe(null);
                }}
              >
                清空
              </Button>
            </div>
            {!canSubmit ? (
              <p className="text-[11px] text-ink-3">
                标题至少 2 个字，产出物描述至少 10 个字
              </p>
            ) : null}
          </CardBody>
        </Card>
      ) : null}

      <div className="grid gap-5 lg:grid-cols-5">
        {/* 按维度看证据 */}
        <Card className="lg:col-span-2">
          <CardHeader
            title="各维度的实证支撑"
            subtitle="哪些能力有产出物可以证明"
            loop="feedback"
          />
          <CardBody className="space-y-3">
            {data.byDimension.map((d) => (
              <div key={d.dimension}>
                <div className="mb-1 flex items-baseline justify-between gap-2">
                  <span className="text-sm" style={{ color: d.color }}>
                    {d.label}
                  </span>
                  <span className="shrink-0 font-mono text-xs text-ink-3">
                    {d.assessed ? `自评 ${d.selfScore}` : "未评估"}
                    <span
                      className="ml-2"
                      style={{
                        color:
                          d.evidenceCount > 0
                            ? "var(--color-ok)"
                            : "var(--color-ink-3)",
                      }}
                    >
                      {d.evidenceCount} 条证据
                    </span>
                  </span>
                </div>
                <Progress
                  value={Math.min(100, d.evidenceCount * 34)}
                  color={d.evidenceCount > 0 ? d.color : "var(--color-surface-2)"}
                />
                {d.topEvidence.length > 0 ? (
                  <ul className="mt-1 space-y-0.5">
                    {d.topEvidence.map((e) => (
                      <li key={e.id} className="text-[11px] text-ink-3">
                        · {e.title}
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
            ))}
          </CardBody>
        </Card>

        {/* 证据列表 */}
        <div className="space-y-4 lg:col-span-3">
          {data.items.length === 0 ? (
            <Card>
              <CardBody>
                <Empty
                  title="还没有证据"
                  hint="从最近完成的一件事开始记。哪怕只是一个小项目，写清楚判断过程就有价值"
                  action={
                    <Button size="sm" onClick={() => setShowForm(true)}>
                      记第一条
                    </Button>
                  }
                />
              </CardBody>
            </Card>
          ) : (
            data.items.map((e) => (
              <Card key={e.id}>
                <CardBody>
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-sm font-medium text-ink">{e.title}</h3>
                        <Tag>{e.kindLabel}</Tag>
                        <span className="text-[11px] text-ink-3">
                          说服力 {"★".repeat(e.strength)}
                        </span>
                      </div>
                      <p className="mt-0.5 text-[11px] text-ink-3">
                        {e.happenedAt ?? e.createdAt.slice(0, 10)}
                        {e.links.length > 0
                          ? ` · 关联：${e.links.map((l) => l.label).join("、")}`
                          : ""}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <span
                        className="font-mono text-xs"
                        style={{
                          color:
                            e.completeness >= 0.8
                              ? "var(--color-ok)"
                              : "var(--color-accent)",
                        }}
                      >
                        {Math.round(e.completeness * 100)}%
                      </span>
                      <button
                        onClick={() =>
                          setExpanded(expanded === e.id ? null : e.id)
                        }
                        className="text-[11px] text-ink-3 hover:text-ink"
                      >
                        {expanded === e.id ? "收起" : "展开"}
                      </button>
                      <button
                        onClick={() => post({ action: "delete", id: e.id }).then((d) => d && load())}
                        className="text-[11px] text-ink-3 hover:text-danger"
                      >
                        删除
                      </button>
                    </div>
                  </div>

                  {e.skills.length > 0 ? (
                    <div className="mt-2 flex flex-wrap gap-1">
                      {e.skills.map((s) => (
                        <Tag key={s.id} tone="brand">
                          {s.name}
                        </Tag>
                      ))}
                    </div>
                  ) : null}

                  {expanded === e.id ? (
                    <div className="mt-3 space-y-2 border-t border-border pt-3">
                      <Field label="产出物" value={e.artifact} />
                      {e.artifactUrl ? (
                        <div>
                          <p className="text-[11px] text-ink-3">链接</p>
                          <a
                            href={e.artifactUrl}
                            target="_blank"
                            rel="noreferrer noopener"
                            className="text-xs text-brand hover:underline"
                          >
                            {e.artifactUrl}
                          </a>
                        </div>
                      ) : null}
                      {e.judgment ? (
                        <Field label="当时的取舍判断" value={e.judgment} />
                      ) : null}
                      {e.setback ? (
                        <Field label="踩过的坑与改进" value={e.setback} />
                      ) : null}
                      {e.outcome ? (
                        <Field label="可量化的结果" value={e.outcome} />
                      ) : null}
                      {e.missingParts.length > 0 ? (
                        <div className="rounded-lg border border-accent/25 bg-accent/8 px-3 py-2">
                          <p className="text-[11px] font-medium text-accent">
                            还可以补强
                          </p>
                          <ul className="mt-1 space-y-0.5">
                            {e.missingParts.map((m, i) => (
                              <li key={i} className="text-[11px] text-ink-2">
                                · {m}
                              </li>
                            ))}
                          </ul>
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                </CardBody>
              </Card>
            ))
          )}
        </div>
      </div>

      <div className="mt-5 flex flex-wrap gap-3">
        <a href="/api/evidence/report" target="_blank" rel="noreferrer">
          <Button variant="outline">导出能力证据报告（Markdown）</Button>
        </a>
        <Link href="/tasks">
          <Button variant="ghost">去任务看板</Button>
        </Link>
      </div>

      <p className="mt-5 rounded-lg border border-border bg-surface-2/30 px-3 py-2.5 text-[11px] leading-relaxed text-ink-3">
        证据不会改变雷达图的分数。自评是「我认为我会」，证据是「我能证明我做过」，
        两者不是一回事——把证据折算成分数会让人误以为写得多就等于能力强。
        系统只做一件事：把「自评很高但没有证据」的落差指出来。
      </p>
    </div>
  );
}

function Field({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-[11px] text-ink-3">{label}</p>
      <p className="mt-0.5 whitespace-pre-line text-xs leading-relaxed text-ink-2">
        {value}
      </p>
    </div>
  );
}
