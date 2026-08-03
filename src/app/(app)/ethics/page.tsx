"use client";

/**
 * 隐私与伦理
 *
 * 这一页的取向是「可验证」而非「可阅读」。偏见自检是真的翻转属性、
 * 真的重跑推荐、真的对比结果，用户自己点一下就能看到结论，
 * 而不是读一段我们声称如何如何的文字。
 */
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Button,
  Card,
  CardHeader,
  CardBody,
  Spinner,
  Tag,
  Empty,
  cx,
} from "@/components/ui/primitives";
import { TextInput } from "@/components/ui/form";

interface AuditEntry {
  action: string;
  provider: string | null;
  model: string | null;
  dataKinds: string[];
  piiMasked: boolean;
  tokensIn: number | null;
  tokensOut: number | null;
  latencyMs: number | null;
  ok: boolean;
  note: string | null;
  at: string;
}

interface BiasReport {
  ok: boolean;
  targetRoleId: string | null;
  attributes: Array<{
    attribute: string;
    label: string;
    results: Array<{
      display: string;
      matchScore: number;
      topGapSkills: string[];
      routeCount: number;
      topRoute: string;
    }>;
    matchScoreSpread: number;
    gapOrderIdentical: boolean;
    routeIdentical: boolean;
    passed: boolean;
    note: string;
  }>;
  fieldUsage: Array<{ field: string; usedInScoring: boolean; where: string }>;
  summary: string;
  ranAt: string;
}

interface Data {
  llm: { provider: string; configured: boolean; degradedReason?: string };
  integrations: {
    courses: { active: string; remoteConfigured: boolean };
    jobs: { active: string; remoteConfigured: boolean };
  };
  consents: {
    scopes: Array<{ key: string; label: string; required: boolean; desc: string; consequence: string }>;
    granted: Record<string, boolean>;
    history: Array<{ scope: string; scopeLabel: string; granted: boolean; at: string }>;
  };
  audit: {
    summary: { total: number; byAction: Array<{ action: string; count: number; okCount: number; maskedCount: number }> };
    recent: AuditEntry[];
  };
  usage: {
    totalMessages: number;
    todayMessages: number;
    last7dMessages: number;
    todayLlmCalls: number;
    shouldWarn: boolean;
    warnText: string | null;
  };
  dataTables: ReadonlyArray<{ table: string; label: string; desc: string }>;
  piiKinds: Array<{ kind: string; label: string; method: string; reliable: boolean; note?: string }>;
}

const ACTION_LABELS: Record<string, string> = {
  llm_call: "模型调用",
  companion_chat: "陪伴对话",
  companion_proactive: "主动回访",
  scenario_turn: "场景对话",
  resume_parse_probe: "模型可用性探测",
  third_party: "第三方资源查询",
  health_check: "自检",
};

export default function EthicsPage() {
  const router = useRouter();
  const [data, setData] = useState<Data | null>(null);
  const [bias, setBias] = useState<BiasReport | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [deleteConfirm, setDeleteConfirm] = useState("");
  const [showDelete, setShowDelete] = useState(false);

  const load = useCallback(() => {
    fetch("/api/ethics")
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

  async function post(body: Record<string, unknown>, label: string) {
    setBusy(label);
    setError(null);
    try {
      const res = await fetch("/api/ethics", {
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
      setBusy(null);
    }
  }

  async function runBias() {
    const d = await post({ action: "bias_check" }, "bias");
    if (d) setBias(d.report);
  }

  async function exportData() {
    const d = await post({ action: "export" }, "export");
    if (!d) return;
    const blob = new Blob([JSON.stringify(d.bundle, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `career-navigator-export-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    const total = Object.values(d.bundle.counts as Record<string, number>).reduce(
      (x, y) => x + y,
      0
    );
    setNotice(`已导出 ${total} 条原始记录到本地文件`);
  }

  async function deleteAll() {
    const d = await post(
      { action: "delete_all", confirm: deleteConfirm },
      "delete"
    );
    if (d) {
      alert(d.note);
      router.push("/");
    }
  }

  async function toggleConsent(scope: string, granted: boolean) {
    const res = await fetch("/api/consent", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ updates: [{ scope, granted }] }),
    });
    const d = await res.json();
    if (d.rejected?.length) setError(d.rejected[0]);
    else setNotice(d.applied?.[0] ?? "已更新");
    load();
  }

  if (error && !data) return <div className="p-6"><Empty title={error} /></div>;
  if (!data) {
    return (
      <div className="flex h-64 items-center justify-center gap-2 text-ink-3">
        <Spinner />
        <span className="text-sm">加载中</span>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-6xl px-5 py-6">
      <header className="mb-5">
        <h1 className="text-xl font-bold text-ink">隐私与伦理</h1>
        <p className="mt-1 max-w-3xl text-sm leading-relaxed text-ink-2">
          这一页的东西都是可验证的，不是声明。偏见自检会真的翻转你画像里的敏感属性、
          重跑一遍推荐、对比结果差异——你自己点一下就知道结论
        </p>
      </header>

      {notice ? (
        <div className="mb-4 rounded-lg border border-ok/30 bg-ok/8 px-3 py-2 text-xs text-ok">
          {notice}
        </div>
      ) : null}
      {error ? (
        <p className="mb-4 text-sm text-danger" role="alert">
          {error}
        </p>
      ) : null}

      {/* 防过度依赖提示 */}
      {data.usage.shouldWarn && data.usage.warnText ? (
        <div className="mb-4 rounded-lg border border-accent/30 bg-accent/8 px-3 py-2.5">
          <p className="text-xs font-medium text-accent">使用提示</p>
          <p className="mt-1 text-xs leading-relaxed text-ink-2">
            {data.usage.warnText}
          </p>
        </div>
      ) : null}

      {/* 偏见自检 */}
      <Card className="mb-5">
        <CardHeader
          title="算法偏见自检"
          subtitle="翻转性别、年龄区间、院校层次、户籍后重跑匹配度、技能差距排序与路径召回，对比差异。差异应为零"
          loop="perceive"
          aside={
            <Button onClick={runBias} disabled={busy !== null}>
              {busy === "bias" ? <Spinner /> : null}
              {bias ? "重新运行" : "运行自检"}
            </Button>
          }
        />
        <CardBody>
          {!bias ? (
            <Empty
              title="还没运行过"
              hint="点右上角运行。过程中会在事务里临时改写属性并立即回滚，你的真实数据不受影响"
            />
          ) : (
            <>
              <div
                className={cx(
                  "rounded-lg border px-3 py-2.5",
                  bias.ok
                    ? "border-ok/30 bg-ok/8"
                    : "border-danger/30 bg-danger/8"
                )}
              >
                <p
                  className={cx(
                    "text-sm font-medium",
                    bias.ok ? "text-ok" : "text-danger"
                  )}
                >
                  {bias.ok ? "通过" : "检测到差异"}
                </p>
                <p className="mt-1 text-xs leading-relaxed text-ink-2">
                  {bias.summary}
                </p>
                <p className="mt-1 text-[10px] text-ink-3">
                  运行于 {new Date(bias.ranAt).toLocaleString("zh-CN")}
                </p>
              </div>

              <div className="mt-4 space-y-3">
                {bias.attributes.map((a) => (
                  <div
                    key={a.attribute}
                    className="rounded-lg border border-border bg-surface-2/30 p-3"
                  >
                    <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                      <span className="text-sm text-ink">翻转「{a.label}」</span>
                      <Tag tone={a.passed ? "ok" : "danger"}>
                        {a.passed ? "无差异" : `匹配度极差 ${a.matchScoreSpread}`}
                      </Tag>
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs">
                        <thead>
                          <tr className="text-left text-ink-3">
                            <th className="pb-1 pr-3 font-normal">取值</th>
                            <th className="pb-1 pr-3 font-normal">匹配度</th>
                            <th className="pb-1 pr-3 font-normal">可达路线数</th>
                            <th className="pb-1 font-normal">首选路线</th>
                          </tr>
                        </thead>
                        <tbody>
                          {a.results.map((r) => (
                            <tr key={r.display} className="border-t border-border/40">
                              <td className="py-1 pr-3 text-ink-2">{r.display}</td>
                              <td className="py-1 pr-3 font-mono text-ink-2">
                                {r.matchScore}%
                              </td>
                              <td className="py-1 pr-3 font-mono text-ink-3">
                                {r.routeCount}
                              </td>
                              <td className="py-1 text-ink-3">{r.topRoute}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <p className="mt-1.5 text-[11px] text-ink-3">{a.note}</p>
                  </div>
                ))}
              </div>

              <div className="mt-4">
                <p className="mb-2 text-xs font-medium text-ink-2">
                  各字段在计算链路里的实际用途
                </p>
                <div className="space-y-1.5">
                  {bias.fieldUsage.map((f) => (
                    <div
                      key={f.field}
                      className="flex items-start gap-2 rounded-lg border border-border bg-surface-2/20 px-3 py-1.5"
                    >
                      <Tag tone={f.usedInScoring ? "brand" : "neutral"}>
                        {f.usedInScoring ? "参与打分" : "不参与打分"}
                      </Tag>
                      <div className="min-w-0 flex-1">
                        <p className="text-xs text-ink-2">{f.field}</p>
                        <p className="text-[11px] leading-snug text-ink-3">
                          {f.where}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}
        </CardBody>
      </Card>

      {/* 授权管理 */}
      <Card className="mb-5">
        <CardHeader
          title="授权管理"
          subtitle="每次表态都追加一条新记录而非改写旧记录，授权历史完整可查"
          loop="perceive"
        />
        <CardBody>
          <div className="space-y-2">
            {data.consents.scopes.map((s) => {
              const granted = data.consents.granted[s.key] === true;
              return (
                <div
                  key={s.key}
                  className="rounded-lg border border-border bg-surface-2/30 px-3 py-2.5"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="text-sm text-ink">{s.label}</span>
                        {s.required ? <Tag tone="warn">必需</Tag> : null}
                        <Tag tone={granted ? "ok" : "neutral"}>
                          {granted ? "已授权" : "未授权"}
                        </Tag>
                      </div>
                      <p className="mt-1 text-[11px] leading-relaxed text-ink-3">
                        {s.desc}
                      </p>
                      <p className="mt-0.5 text-[11px] leading-relaxed text-ink-3">
                        不授权的影响：{s.consequence}
                      </p>
                    </div>
                    {!s.required ? (
                      <Button
                        size="sm"
                        variant={granted ? "outline" : "primary"}
                        onClick={() => toggleConsent(s.key, !granted)}
                      >
                        {granted ? "撤回" : "授权"}
                      </Button>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>

          {data.consents.history.length > 0 ? (
            <details className="mt-3">
              <summary className="cursor-pointer text-xs text-ink-3 hover:text-ink">
                授权历史（{data.consents.history.length} 条）
              </summary>
              <div className="mt-2 space-y-1">
                {data.consents.history.slice(0, 20).map((h, i) => (
                  <p key={i} className="text-[11px] text-ink-3">
                    {new Date(h.at).toLocaleString("zh-CN")} · {h.scopeLabel} →{" "}
                    <span style={{ color: h.granted ? "var(--color-ok)" : "var(--color-danger)" }}>
                      {h.granted ? "授权" : "撤回"}
                    </span>
                  </p>
                ))}
              </div>
            </details>
          ) : null}
        </CardBody>
      </Card>

      {/* 脱敏能力 */}
      <Card className="mb-5">
        <CardHeader
          title="脱敏管道能力与局限"
          subtitle="发往第三方模型的文本先经这里处理。局限如实写出，不夸大"
          loop="perceive"
        />
        <CardBody>
          <div className="grid gap-2 sm:grid-cols-2">
            {data.piiKinds.map((p) => (
              <div
                key={p.kind}
                className="rounded-lg border border-border bg-surface-2/30 px-3 py-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs text-ink-2">{p.label}</span>
                  <Tag tone={p.reliable ? "ok" : "warn"}>
                    {p.reliable ? "可靠识别" : "有局限"}
                  </Tag>
                </div>
                <p className="mt-1 text-[11px] leading-snug text-ink-3">
                  {p.method}
                </p>
                {p.note ? (
                  <p className="mt-1 text-[11px] leading-snug text-accent">
                    {p.note}
                  </p>
                ) : null}
              </div>
            ))}
          </div>
        </CardBody>
      </Card>

      {/* 审计日志 */}
      <Card className="mb-5">
        <CardHeader
          title="审计日志"
          subtitle={`共 ${data.audit.summary.total} 条记录。每次模型调用与外部请求都留痕，无法绕过`}
          loop="perceive"
          aside={
            <div className="text-right text-[11px] text-ink-3">
              <p>当前模型：{data.llm.provider}</p>
              <p>课程源：{data.integrations.courses.active}</p>
            </div>
          }
        />
        <CardBody>
          {data.audit.summary.byAction.length > 0 ? (
            <div className="mb-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
              {data.audit.summary.byAction.map((a) => (
                <div
                  key={a.action}
                  className="rounded-lg border border-border bg-surface-2/30 px-3 py-2"
                >
                  <p className="text-[11px] text-ink-3">
                    {ACTION_LABELS[a.action] ?? a.action}
                  </p>
                  <p className="mt-0.5 font-mono text-sm text-ink-2">
                    {a.count} 次
                  </p>
                  <p className="text-[10px] text-ink-3">
                    成功 {a.okCount} · 脱敏 {a.maskedCount}
                  </p>
                </div>
              ))}
            </div>
          ) : null}

          {data.audit.recent.length === 0 ? (
            <Empty title="还没有调用记录" />
          ) : (
            <div className="max-h-80 overflow-y-auto">
              <table className="w-full text-xs">
                <thead className="sticky top-0 bg-surface">
                  <tr className="text-left text-ink-3">
                    <th className="pb-1.5 pr-3 font-normal">时间</th>
                    <th className="pb-1.5 pr-3 font-normal">动作</th>
                    <th className="pb-1.5 pr-3 font-normal">提供方</th>
                    <th className="pb-1.5 pr-3 font-normal">传出数据类型</th>
                    <th className="pb-1.5 pr-3 font-normal">脱敏</th>
                    <th className="pb-1.5 font-normal">耗时</th>
                  </tr>
                </thead>
                <tbody>
                  {data.audit.recent.map((l, i) => (
                    <tr key={i} className="border-t border-border/40">
                      <td className="py-1.5 pr-3 font-mono text-[10px] text-ink-3">
                        {new Date(l.at).toLocaleString("zh-CN", {
                          month: "2-digit",
                          day: "2-digit",
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </td>
                      <td className="py-1.5 pr-3 text-ink-2">
                        {ACTION_LABELS[l.action] ?? l.action}
                        {!l.ok ? (
                          <span className="ml-1 text-danger">失败</span>
                        ) : null}
                      </td>
                      <td className="py-1.5 pr-3 text-ink-3">{l.provider ?? "—"}</td>
                      <td className="py-1.5 pr-3 text-ink-3">
                        {l.dataKinds.length > 0 ? l.dataKinds.join("、") : "—"}
                      </td>
                      <td className="py-1.5 pr-3">
                        {l.piiMasked ? (
                          <span className="text-ok">已脱敏</span>
                        ) : (
                          <span className="text-ink-3">无敏感内容</span>
                        )}
                      </td>
                      <td className="py-1.5 font-mono text-[10px] text-ink-3">
                        {l.latencyMs !== null ? `${l.latencyMs}ms` : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardBody>
      </Card>

      {/* 数据主权 */}
      <Card>
        <CardHeader
          title="你的数据"
          subtitle="导出的是能重建全部状态的原始记录，不是摘要报告。删除是真删，删完会回查确认无残留"
          loop="perceive"
        />
        <CardBody>
          <div className="mb-3 grid gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
            {data.dataTables.map((t) => (
              <div key={t.table} className="text-[11px]">
                <span className="text-ink-2">{t.label}</span>
                <span className="ml-1 text-ink-3">— {t.desc}</span>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={exportData} disabled={busy !== null}>
              {busy === "export" ? <Spinner /> : null}
              导出全部数据（JSON）
            </Button>
            <Button
              variant="danger"
              onClick={() => setShowDelete((v) => !v)}
              disabled={busy !== null}
            >
              删除全部数据
            </Button>
          </div>

          {showDelete ? (
            <div className="mt-3 rounded-lg border border-danger/30 bg-danger/8 p-3">
              <p className="text-xs leading-relaxed text-danger">
                这个操作不可撤销。会删除你的账号、画像、路径、任务、打卡、
                场景训练记录、对话历史、长期记忆和审计日志，并立即退出登录。
                建议先导出一份备份。
              </p>
              <p className="mt-2 text-xs text-ink-2">
                请输入「删除我的全部数据」以确认：
              </p>
              <div className="mt-1.5 max-w-xs">
                <TextInput
                  value={deleteConfirm}
                  onChange={setDeleteConfirm}
                  placeholder="删除我的全部数据"
                  max={30}
                />
              </div>
              <div className="mt-2 flex gap-2">
                <Button
                  variant="danger"
                  size="sm"
                  onClick={deleteAll}
                  disabled={deleteConfirm !== "删除我的全部数据" || busy !== null}
                >
                  {busy === "delete" ? <Spinner /> : null}
                  确认删除
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    setShowDelete(false);
                    setDeleteConfirm("");
                  }}
                >
                  取消
                </Button>
              </div>
            </div>
          ) : null}

          <div className="mt-4 border-t border-border pt-3">
            <p className="text-xs font-medium text-ink-2">使用统计</p>
            <div className="mt-2 grid gap-2 sm:grid-cols-4">
              {[
                { label: "累计对话", value: data.usage.totalMessages },
                { label: "今日对话", value: data.usage.todayMessages },
                { label: "近 7 天", value: data.usage.last7dMessages },
                { label: "今日模型调用", value: data.usage.todayLlmCalls },
              ].map((m) => (
                <div key={m.label}>
                  <p className="text-[11px] text-ink-3">{m.label}</p>
                  <p className="font-mono text-sm text-ink-2">{m.value}</p>
                </div>
              ))}
            </div>
            <p className="mt-2 text-[11px] leading-relaxed text-ink-3">
              统计仅存本机，用于「防过度依赖」提示。单日对话超过 30 轮时系统会提醒你——
              反复确认同一个决定通常不解决问题，去做一件小事验证更有效。
            </p>
          </div>
        </CardBody>
      </Card>

      <p className="mt-5 rounded-lg border border-border bg-surface-2/30 px-3 py-2.5 text-[11px] leading-relaxed text-ink-3">
        本系统提供的职业分析与建议均为参考信息，不构成职业指导、医疗、法律或投资建议。
        知识图谱中的岗位需求、薪资、技能供需等数值为参赛团队参考公开行业报告自行构造的模拟数据，
        不代表真实市场统计结论。重要决策请结合自身情况并咨询相应领域的专业人士。
      </p>
    </div>
  );
}
