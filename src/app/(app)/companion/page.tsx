"use client";

/**
 * AI 伙伴
 *
 * 记忆面板是这一页的重点，不是附属功能：AI 记住了什么必须能被看到、
 * 改掉、删掉。记错一件事却改不了，后面所有建议都会跟着偏。
 */
import { useCallback, useEffect, useRef, useState } from "react";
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
import { TextArea, TextInput, OptionGroup } from "@/components/ui/form";

interface Msg {
  id: string;
  role: string;
  content: string;
  emotion: string | null;
  createdAt: string;
}

interface Memory {
  id: string;
  kind: string;
  content: string;
  source: string | null;
  pinned: boolean;
  updatedAt: string;
}

interface Data {
  persona: string;
  personas: Array<{ key: string; name: string; icon: string; tagline: string }>;
  messages: Msg[];
  memories: Memory[];
  memoryKindLabels: Record<string, string>;
  emotionLabels: Record<string, string>;
  emotionTrend: { counts: Record<string, number>; recentStreak: { emotion: string; days: number } | null };
  moodSignals: { stuckCount: number; anxiousCount: number; lastMood: string | null };
  proactive: { message: string; reason: string } | null;
}

export default function CompanionPage() {
  const router = useRouter();
  const [data, setData] = useState<Data | null>(null);
  const [draft, setDraft] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [partial, setPartial] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [newMemories, setNewMemories] = useState<Array<{ kind: string; content: string }>>([]);
  const [showMemories, setShowMemories] = useState(false);
  const [editing, setEditing] = useState<{ id: string; content: string } | null>(null);
  const [addForm, setAddForm] = useState({ kind: "preference", content: "" });
  const bottomRef = useRef<HTMLDivElement>(null);

  const load = useCallback(() => {
    fetch("/api/companion")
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

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [data?.messages.length, partial]);

  async function send() {
    if (!draft.trim() || streaming) return;
    const text = draft.trim();
    setDraft("");
    setStreaming(true);
    setPartial("");
    setError(null);
    setNewMemories([]);

    // 乐观插入用户消息
    setData((d) =>
      d
        ? {
            ...d,
            messages: [
              ...d.messages,
              {
                id: `tmp_${Date.now()}`,
                role: "user",
                content: text,
                emotion: null,
                createdAt: new Date().toISOString(),
              },
            ],
            proactive: null,
          }
        : d
    );

    try {
      const res = await fetch("/api/companion", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "chat", message: text }),
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({ error: "对话失败" }));
        throw new Error(err.error ?? "对话失败");
      }
      if (!res.body) throw new Error("无响应流");

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let accumulated = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const frames = buffer.split("\n\n");
        buffer = frames.pop() ?? "";

        for (const frame of frames) {
          const eventLine = frame.split("\n").find((l) => l.startsWith("event:"));
          const dataLine = frame.split("\n").find((l) => l.startsWith("data:"));
          if (!eventLine || !dataLine) continue;

          const event = eventLine.slice(6).trim();
          let payload: Record<string, unknown>;
          try {
            payload = JSON.parse(dataLine.slice(5).trim());
          } catch {
            continue;
          }

          if (event === "delta") {
            accumulated += String(payload.text ?? "");
            setPartial(accumulated);
          } else if (event === "done") {
            setNewMemories(
              (payload.newMemories as Array<{ kind: string; content: string }>) ?? []
            );
            if (payload.degraded) setNotice("当前为降级模式，回复来自本地兜底模型");
          } else if (event === "error") {
            throw new Error(String(payload.message ?? "对话失败"));
          }
        }
      }

      setPartial("");
      load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "对话失败");
      setPartial("");
      setDraft(text);
    } finally {
      setStreaming(false);
    }
  }

  async function switchPersona(persona: string) {
    const res = await fetch("/api/companion", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "set_persona", persona }),
    });
    const d = await res.json();
    if (d.ok) {
      setNotice(d.note);
      load();
    }
  }

  async function memoryAction(body: Record<string, unknown>) {
    const res = await fetch("/api/companion/memory", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const d = await res.json();
    if (d.ok) {
      setData((prev) => (prev ? { ...prev, memories: d.memories } : prev));
      setEditing(null);
    } else {
      setError(d.error ?? "操作失败");
    }
  }

  async function clearHistory() {
    const res = await fetch("/api/companion", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "clear_history" }),
    });
    const d = await res.json();
    if (d.ok) {
      setNotice(d.note);
      load();
    }
  }

  if (error && !data) return <div className="p-6"><Empty title={error} /></div>;
  if (!data) {
    return (
      <div className="flex h-64 items-center justify-center gap-2 text-ink-3">
        <Spinner />
        <span className="text-sm">加载对话</span>
      </div>
    );
  }

  const negativeStreak = data.emotionTrend.recentStreak;

  return (
    <div className="mx-auto w-full max-w-6xl px-5 py-6">
      <header className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-ink">AI 伙伴</h1>
          <p className="mt-1 text-sm text-ink-2">
            它记得你的偏好、卡点和为什么出发。记忆可查、可改、可删
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => setShowMemories((v) => !v)}>
            记忆 ({data.memories.length})
          </Button>
        </div>
      </header>

      {notice ? (
        <div className="mb-4 rounded-lg border border-info/25 bg-info/8 px-3 py-2 text-xs text-info">
          {notice}
        </div>
      ) : null}

      {/* 人格切换 */}
      <Card className="mb-4">
        <CardBody className="py-3">
          <p className="mb-2 text-xs text-ink-2">陪伴风格</p>
          <div className="grid gap-2 sm:grid-cols-3">
            {data.personas.map((p) => (
              <button
                key={p.key}
                onClick={() => switchPersona(p.key)}
                className={cx(
                  "rounded-lg border px-3 py-2 text-left transition-colors",
                  data.persona === p.key
                    ? "border-brand bg-brand/12"
                    : "border-border hover:border-ink-3"
                )}
              >
                <span
                  className={cx(
                    "text-sm",
                    data.persona === p.key ? "text-brand" : "text-ink-2"
                  )}
                >
                  {p.icon} {p.name}
                </span>
                <span className="mt-0.5 block text-[11px] text-ink-3">
                  {p.tagline}
                </span>
              </button>
            ))}
          </div>
        </CardBody>
      </Card>

      {showMemories ? (
        <Card className="mb-4">
          <CardHeader
            title="长期记忆"
            subtitle="AI 记住的关于你的事。记错了直接改或删——记错一件事，后面的建议都会跟着偏"
            loop="feedback"
          />
          <CardBody>
            {data.memories.length === 0 ? (
              <Empty
                title="还没有记忆"
                hint="聊几轮之后，值得长期记住的信息会自动被提炼出来"
              />
            ) : (
              <div className="space-y-2">
                {data.memories.map((m) => (
                  <div
                    key={m.id}
                    className={cx(
                      "rounded-lg border px-3 py-2",
                      m.pinned
                        ? "border-accent/30 bg-accent/8"
                        : "border-border bg-surface-2/30"
                    )}
                  >
                    {editing?.id === m.id ? (
                      <div className="space-y-2">
                        <TextArea
                          value={editing.content}
                          onChange={(v) => setEditing({ ...editing, content: v })}
                          rows={2}
                          max={200}
                        />
                        <div className="flex gap-2">
                          <Button
                            size="sm"
                            onClick={() =>
                              memoryAction({
                                action: "update",
                                memoryId: m.id,
                                content: editing.content,
                              })
                            }
                          >
                            保存
                          </Button>
                          <Button size="sm" variant="ghost" onClick={() => setEditing(null)}>
                            取消
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <>
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <Tag tone={m.pinned ? "warn" : "neutral"}>
                              {data.memoryKindLabels[m.kind] ?? m.kind}
                            </Tag>
                            <p className="mt-1 text-sm leading-relaxed text-ink-2">
                              {m.content}
                            </p>
                            {m.source ? (
                              <p className="mt-0.5 text-[10px] text-ink-3">
                                来源：{m.source}
                              </p>
                            ) : null}
                          </div>
                          <div className="flex shrink-0 gap-1.5 text-[11px]">
                            <button
                              onClick={() =>
                                memoryAction({
                                  action: "update",
                                  memoryId: m.id,
                                  pinned: !m.pinned,
                                })
                              }
                              className="text-ink-3 hover:text-accent"
                              title="置顶的记忆一定会进入对话上下文"
                            >
                              {m.pinned ? "取消置顶" : "置顶"}
                            </button>
                            <button
                              onClick={() => setEditing({ id: m.id, content: m.content })}
                              className="text-ink-3 hover:text-ink"
                            >
                              改
                            </button>
                            <button
                              onClick={() =>
                                memoryAction({ action: "delete", memoryId: m.id })
                              }
                              className="text-ink-3 hover:text-danger"
                            >
                              删
                            </button>
                          </div>
                        </div>
                      </>
                    )}
                  </div>
                ))}
              </div>
            )}

            <div className="mt-4 border-t border-border pt-3">
              <p className="mb-2 text-xs text-ink-2">手动添加一条</p>
              <div className="space-y-2">
                <OptionGroup
                  columns={4}
                  value={addForm.kind as never}
                  onChange={(v) => setAddForm({ ...addForm, kind: v })}
                  options={Object.entries(data.memoryKindLabels).map(([k, v]) => ({
                    value: k as never,
                    label: v,
                  }))}
                />
                <TextInput
                  value={addForm.content}
                  onChange={(v) => setAddForm({ ...addForm, content: v })}
                  placeholder="比如：晚上时间碎片化，只能做 30 分钟以内的任务"
                  max={200}
                />
                <Button
                  size="sm"
                  variant="outline"
                  disabled={addForm.content.trim().length < 2}
                  onClick={() => {
                    memoryAction({
                      action: "add",
                      kind: addForm.kind,
                      content: addForm.content.trim(),
                    });
                    setAddForm({ kind: "preference", content: "" });
                  }}
                >
                  添加
                </Button>
              </div>
            </div>
          </CardBody>
        </Card>
      ) : null}

      {/* 情绪信号 */}
      {negativeStreak || data.moodSignals.stuckCount >= 3 ? (
        <div className="mb-4 rounded-lg border border-accent/30 bg-accent/8 px-3 py-2.5">
          <p className="text-xs leading-relaxed text-accent">
            {negativeStreak
              ? `你最近连续 ${negativeStreak.days} 次表现出${
                  data.emotionLabels[negativeStreak.emotion]
                }情绪。`
              : `最近 14 天有 ${data.moodSignals.stuckCount} 次打卡标记为「卡住了」。`}
            这种时候伙伴会先接住情绪再谈方法，不会给你加任务。
          </p>
        </div>
      ) : null}

      {/* 主动回访 */}
      {data.proactive && data.messages.length === 0 ? (
        <Card className="mb-4">
          <CardBody>
            <p className="mb-1 text-[11px] text-ink-3">
              主动回访 · 触发原因：{data.proactive.reason}
            </p>
            <p className="text-sm leading-relaxed text-ink">
              {data.proactive.message}
            </p>
          </CardBody>
        </Card>
      ) : null}

      {/* 对话 */}
      <Card>
        <CardBody className="min-h-[300px]">
          {data.messages.length === 0 && !partial ? (
            <Empty
              title="还没聊过"
              hint="可以说说你最近卡在哪、担心什么，或者只是想找人说说话"
            />
          ) : (
            <div className="space-y-3">
              {data.messages.map((m) => (
                <div
                  key={m.id}
                  className={cx(
                    "flex",
                    m.role === "user" ? "justify-end" : "justify-start"
                  )}
                >
                  <div
                    className={cx(
                      "max-w-[85%] rounded-xl px-3.5 py-2.5",
                      m.role === "user"
                        ? "bg-brand/15 text-ink"
                        : "border border-border bg-surface-2/40 text-ink-2"
                    )}
                  >
                    <p className="whitespace-pre-line text-sm leading-relaxed">
                      {m.content}
                    </p>
                    {m.emotion && m.emotion !== "neutral" ? (
                      <p className="mt-1 text-[10px] text-ink-3">
                        识别到情绪：{data.emotionLabels[m.emotion] ?? m.emotion}
                      </p>
                    ) : null}
                  </div>
                </div>
              ))}

              {partial ? (
                <div className="flex justify-start">
                  <div className="max-w-[85%] rounded-xl border border-border bg-surface-2/40 px-3.5 py-2.5">
                    <p className="whitespace-pre-line text-sm leading-relaxed text-ink-2">
                      {partial}
                      <span className="ml-0.5 inline-block h-3.5 w-1.5 animate-pulse bg-brand align-middle" />
                    </p>
                  </div>
                </div>
              ) : streaming ? (
                <div className="flex justify-start">
                  <div className="flex items-center gap-2 rounded-xl border border-border bg-surface-2/40 px-3.5 py-2.5 text-ink-3">
                    <Spinner />
                    <span className="text-xs">正在想</span>
                  </div>
                </div>
              ) : null}
              <div ref={bottomRef} />
            </div>
          )}
        </CardBody>
      </Card>

      {newMemories.length > 0 ? (
        <div className="mt-3 rounded-lg border border-brand/25 bg-brand/8 px-3 py-2">
          <p className="text-[11px] text-brand">
            从这轮对话记住了 {newMemories.length} 条信息（可在记忆面板查看修改）
          </p>
          {newMemories.map((m, i) => (
            <p key={i} className="mt-0.5 text-xs text-ink-2">
              · [{data.memoryKindLabels[m.kind] ?? m.kind}] {m.content}
            </p>
          ))}
        </div>
      ) : null}

      {error ? (
        <p className="mt-3 text-sm text-danger" role="alert">
          {error}
        </p>
      ) : null}

      <div className="mt-4">
        <TextArea
          value={draft}
          onChange={setDraft}
          placeholder="说说你最近怎么样…"
          rows={3}
          max={3000}
        />
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-3">
            <button
              onClick={clearHistory}
              className="text-[11px] text-ink-3 hover:text-danger"
            >
              清空对话历史
            </button>
            <span className="text-[11px] text-ink-3">
              涉及职业选择的问题，伙伴会先反问帮你想清楚，而不是替你决定
            </span>
          </div>
          <Button onClick={send} disabled={streaming || !draft.trim()}>
            {streaming ? <Spinner /> : null}
            发送
          </Button>
        </div>
      </div>

      <p className="mt-4 text-[11px] leading-relaxed text-ink-3">
        AI 给出的是参考意见而非专业建议。涉及医疗、法律、投资等专业领域，请咨询相应资质的专业人士。
      </p>
    </div>
  );
}
