"use client";

/**
 * 任务看板
 *
 * 设计取向：不做「拖拽三列」那种看起来酷但手机上没法用的看板。
 * 按状态分组、点按钮流转，移动端和桌面都能用。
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
import { NumberInput, TextInput } from "@/components/ui/form";
import { toLocalDate } from "@/lib/domain/pacing";

interface Task {
  id: string;
  unitId: string | null;
  unitTitle: string | null;
  title: string;
  detail: string | null;
  acceptance: string | null;
  estHours: number;
  difficulty: number;
  dueDate: string | null;
  status: string;
  actualHours: number | null;
}

interface TasksData {
  tasks: Task[];
  checkins: {
    total: number;
    streak: number;
    thisWeekMinutes: number;
    recent: Array<{ date: string; minutes: number; mood: string | null }>;
  };
  reminders: Array<{ kind: string; level: string; text: string }>;
  week: {
    start: string;
    budgetHours: number;
    plannedHours: number;
    doneHours: number;
  };
  stats: { todo: number; doing: number; done: number; overdue: number };
}

const MOODS = [
  { key: "great", label: "状态很好", emoji: "🚀" },
  { key: "ok", label: "还行", emoji: "🙂" },
  { key: "tired", label: "有点累", emoji: "😮‍💨" },
  { key: "stuck", label: "卡住了", emoji: "😣" },
  { key: "anxious", label: "有点焦虑", emoji: "😰" },
];

export default function TasksPage() {
  const router = useRouter();
  const [data, setData] = useState<TasksData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [planNotes, setPlanNotes] = useState<string[] | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [checkinMinutes, setCheckinMinutes] = useState<number | "">(60);
  const [checkinMood, setCheckinMood] = useState<string | null>(null);
  const [checkinResponse, setCheckinResponse] = useState<string | null>(null);
  const [newTask, setNewTask] = useState({ title: "", hours: 1 as number | "" });

  const load = useCallback(() => {
    fetch("/api/tasks")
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

  async function post(body: Record<string, unknown>) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/tasks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const d = await res.json();
      if (!res.ok || !d.ok) throw new Error(d.error ?? "操作失败");
      if (d.plan) {
        setPlanNotes([
          ...d.plan.notes,
          ...(d.plan.skippedForCapacity.length > 0
            ? [
                `另有 ${d.plan.skippedForCapacity.length} 项因超出本周可投入时间未排入`,
              ]
            : []),
        ]);
      }
      if (d.message) setMessage(d.message);
      load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "操作失败");
    } finally {
      setBusy(false);
    }
  }

  async function checkin() {
    setBusy(true);
    try {
      const res = await fetch("/api/checkin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          minutes: checkinMinutes === "" ? 0 : checkinMinutes,
          mood: checkinMood ?? undefined,
        }),
      });
      const d = await res.json();
      if (d.ok) {
        setCheckinResponse(d.response);
        load();
      }
    } finally {
      setBusy(false);
    }
  }

  if (error && !data) return <div className="p-6"><Empty title={error} /></div>;
  if (!data) {
    return (
      <div className="flex h-64 items-center justify-center gap-2 text-ink-3">
        <Spinner />
        <span className="text-sm">加载任务</span>
      </div>
    );
  }

  const groups = [
    { key: "doing", label: "进行中", tasks: data.tasks.filter((t) => t.status === "doing") },
    { key: "todo", label: "待开始", tasks: data.tasks.filter((t) => t.status === "todo") },
    { key: "overdue", label: "已过期", tasks: data.tasks.filter((t) => t.status === "overdue") },
    { key: "done", label: "已完成", tasks: data.tasks.filter((t) => t.status === "done") },
  ];

  const today = toLocalDate(new Date());
  const checkedToday = data.checkins.recent.some((c) => c.date === today);

  return (
    <div className="mx-auto w-full max-w-6xl px-5 py-6">
      <header className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-ink">任务看板</h1>
          <p className="mt-1 text-sm text-ink-2">
            路径落到每天。周计划按你的可投入时间排布，不会给你排一份做不完的清单
          </p>
        </div>
        <Button onClick={() => post({ action: "generate_week" })} disabled={busy}>
          {busy ? <Spinner /> : null}
          生成本周计划
        </Button>
      </header>

      {/* 提醒中心 */}
      {data.reminders.length > 0 ? (
        <div className="mb-5 space-y-2">
          {data.reminders.map((r, i) => (
            <div
              key={i}
              className={cx(
                "rounded-lg border px-3 py-2 text-xs leading-relaxed",
                r.level === "danger"
                  ? "border-danger/30 bg-danger/8 text-danger"
                  : r.level === "warn"
                    ? "border-accent/30 bg-accent/8 text-accent"
                    : "border-info/25 bg-info/8 text-info"
              )}
            >
              {r.text}
            </div>
          ))}
        </div>
      ) : null}

      {planNotes ? (
        <Card className="mb-5">
          <CardBody>
            <p className="mb-1.5 text-xs font-medium text-brand">周计划说明</p>
            {planNotes.map((n, i) => (
              <p key={i} className="text-xs leading-relaxed text-ink-2">
                · {n}
              </p>
            ))}
          </CardBody>
        </Card>
      ) : null}

      {message ? (
        <div className="mb-5 rounded-lg border border-ok/30 bg-ok/8 px-3 py-2 text-xs text-ok">
          {message}
        </div>
      ) : null}

      <div className="grid gap-5 lg:grid-cols-3">
        {/* 本周概览 + 打卡 */}
        <div className="space-y-5">
          <Card>
            <CardHeader title="本周" loop="execute" />
            <CardBody className="space-y-3">
              <div>
                <div className="mb-1 flex justify-between text-xs">
                  <span className="text-ink-2">已排 / 可投入</span>
                  <span className="font-mono text-ink-3">
                    {data.week.plannedHours} / {data.week.budgetHours} 小时
                  </span>
                </div>
                <Progress
                  value={
                    data.week.budgetHours
                      ? (data.week.plannedHours / data.week.budgetHours) * 100
                      : 0
                  }
                  color={
                    data.week.plannedHours > data.week.budgetHours * 1.2
                      ? "var(--color-danger)"
                      : "var(--color-brand)"
                  }
                />
              </div>
              <div>
                <div className="mb-1 flex justify-between text-xs">
                  <span className="text-ink-2">已完成工时</span>
                  <span className="font-mono text-ink-3">
                    {data.week.doneHours} 小时
                  </span>
                </div>
                <Progress
                  value={
                    data.week.plannedHours
                      ? (data.week.doneHours / data.week.plannedHours) * 100
                      : 0
                  }
                  color="var(--color-ok)"
                />
              </div>
              <div className="grid grid-cols-4 gap-2 pt-1">
                {[
                  { label: "待开始", value: data.stats.todo, color: "var(--color-ink-2)" },
                  { label: "进行中", value: data.stats.doing, color: "var(--color-info)" },
                  { label: "已完成", value: data.stats.done, color: "var(--color-ok)" },
                  { label: "过期", value: data.stats.overdue, color: "var(--color-danger)" },
                ].map((s) => (
                  <div key={s.label} className="text-center">
                    <p className="font-mono text-lg" style={{ color: s.color }}>
                      {s.value}
                    </p>
                    <p className="text-[10px] text-ink-3">{s.label}</p>
                  </div>
                ))}
              </div>
            </CardBody>
          </Card>

          <Card>
            <CardHeader
              title="今日打卡"
              loop="execute"
              aside={
                <Tag tone={data.checkins.streak >= 7 ? "ok" : "neutral"}>
                  连续 {data.checkins.streak} 天
                </Tag>
              }
            />
            <CardBody>
              {checkedToday && !checkinResponse ? (
                <p className="text-sm text-ok">今天已打卡</p>
              ) : null}
              <div className="space-y-3">
                <div>
                  <p className="mb-1 text-xs text-ink-2">今天投入了多少分钟</p>
                  <NumberInput
                    value={checkinMinutes}
                    onChange={setCheckinMinutes}
                    min={0}
                    max={1440}
                    suffix="分钟"
                  />
                </div>
                <div>
                  <p className="mb-1.5 text-xs text-ink-2">状态怎么样</p>
                  <div className="flex flex-wrap gap-1.5">
                    {MOODS.map((m) => (
                      <button
                        key={m.key}
                        onClick={() => setCheckinMood(m.key)}
                        className={cx(
                          "rounded-md border px-2 py-1 text-[11px] transition-colors",
                          checkinMood === m.key
                            ? "border-brand bg-brand/12 text-brand"
                            : "border-border text-ink-3 hover:text-ink-2"
                        )}
                      >
                        {m.emoji} {m.label}
                      </button>
                    ))}
                  </div>
                </div>
                <Button className="w-full" onClick={checkin} disabled={busy}>
                  {checkedToday ? "更新今日打卡" : "打卡"}
                </Button>
                {checkinResponse ? (
                  <p className="rounded-lg border border-brand/25 bg-brand/8 px-3 py-2 text-xs leading-relaxed text-brand">
                    {checkinResponse}
                  </p>
                ) : null}
              </div>

              {data.checkins.recent.length > 0 ? (
                <div className="mt-4 border-t border-border pt-3">
                  <p className="mb-2 text-[11px] text-ink-3">最近 14 天</p>
                  <div className="flex gap-1">
                    {Array.from({ length: 14 }).map((_, i) => {
                      const d = new Date();
                      d.setDate(d.getDate() - (13 - i));
                      const key = toLocalDate(d);
                      const rec = data.checkins.recent.find((c) => c.date === key);
                      return (
                        <div
                          key={key}
                          title={
                            rec ? `${key} · ${rec.minutes} 分钟` : `${key} 未打卡`
                          }
                          className="h-6 flex-1 rounded"
                          style={{
                            background: rec
                              ? `color-mix(in oklab, var(--color-brand) ${Math.min(
                                  100,
                                  25 + (rec.minutes / 120) * 75
                                )}%, var(--color-surface-2))`
                              : "var(--color-surface-2)",
                          }}
                        />
                      );
                    })}
                  </div>
                </div>
              ) : null}
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="加一个自己的任务" loop="execute" />
            <CardBody className="space-y-2">
              <TextInput
                value={newTask.title}
                onChange={(v) => setNewTask({ ...newTask, title: v })}
                placeholder="任务名称"
                max={100}
              />
              <NumberInput
                value={newTask.hours}
                onChange={(v) => setNewTask({ ...newTask, hours: v })}
                min={0.5}
                max={40}
                suffix="小时"
              />
              <Button
                variant="outline"
                className="w-full"
                disabled={busy || !newTask.title.trim()}
                onClick={() => {
                  post({
                    action: "create",
                    title: newTask.title.trim(),
                    estHours: newTask.hours === "" ? 1 : newTask.hours,
                  });
                  setNewTask({ title: "", hours: 1 });
                }}
              >
                添加
              </Button>
            </CardBody>
          </Card>
        </div>

        {/* 任务列表 */}
        <div className="space-y-5 lg:col-span-2">
          {data.tasks.length === 0 ? (
            <Card>
              <CardBody>
                <Empty
                  title="还没有任务"
                  hint="生成职业路径后，点「生成本周计划」把学习单元拆成这周能做完的任务"
                  action={
                    <Link href="/path">
                      <Button size="sm">去看职业路径</Button>
                    </Link>
                  }
                />
              </CardBody>
            </Card>
          ) : (
            groups
              .filter((g) => g.tasks.length > 0)
              .map((g) => (
                <Card key={g.key}>
                  <CardHeader
                    title={`${g.label}（${g.tasks.length}）`}
                    loop="execute"
                  />
                  <CardBody className="space-y-2">
                    {g.tasks.map((t) => (
                      <TaskCard
                        key={t.id}
                        task={t}
                        busy={busy}
                        onStatus={(status, actualHours) =>
                          post({
                            action: "set_status",
                            taskId: t.id,
                            status,
                            actualHours,
                          })
                        }
                        onReschedule={(dueDate) =>
                          post({ action: "reschedule", taskId: t.id, dueDate })
                        }
                      />
                    ))}
                  </CardBody>
                </Card>
              ))
          )}
        </div>
      </div>

      <div className="mt-5">
        <Link href="/resources">
          <Button variant="outline">看看匹配的课程与岗位</Button>
        </Link>
      </div>
    </div>
  );
}

function TaskCard({
  task,
  busy,
  onStatus,
  onReschedule,
}: {
  task: Task;
  busy: boolean;
  onStatus: (s: "todo" | "doing" | "done" | "dropped", h?: number) => void;
  onReschedule: (d: string) => void;
}) {
  const [hours, setHours] = useState<number | "">(task.estHours);
  const [expanded, setExpanded] = useState(false);
  const overdue = task.status === "overdue";
  const done = task.status === "done";

  function nextFriday(): string {
    const d = new Date();
    d.setDate(d.getDate() + ((5 - d.getDay() + 7) % 7 || 7));
    return toLocalDate(d);
  }

  return (
    <div
      className={cx(
        "rounded-lg border px-3 py-2.5",
        done
          ? "border-ok/25 bg-ok/6"
          : overdue
            ? "border-danger/25 bg-danger/6"
            : "border-border bg-surface-2/30"
      )}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <p className={cx("text-sm", done ? "text-ink-3 line-through" : "text-ink")}>
            {task.title}
          </p>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-ink-3">
            {task.unitTitle ? <span>来自：{task.unitTitle}</span> : <span>自建任务</span>}
            <span>·</span>
            <span className="font-mono">{task.estHours}h</span>
            {task.dueDate ? (
              <>
                <span>·</span>
                <span className={overdue ? "text-danger" : ""}>
                  截止 {task.dueDate}
                </span>
              </>
            ) : null}
            <span>·</span>
            <span>难度 {"●".repeat(task.difficulty)}</span>
          </div>
        </div>
        <button
          onClick={() => setExpanded((v) => !v)}
          className="shrink-0 text-[11px] text-ink-3 hover:text-ink"
        >
          {expanded ? "收起" : "详情"}
        </button>
      </div>

      {expanded ? (
        <div className="mt-2 space-y-1.5 border-t border-border/50 pt-2">
          {task.detail ? (
            <p className="text-[11px] leading-relaxed text-ink-2">{task.detail}</p>
          ) : null}
          {task.acceptance ? (
            <p className="rounded bg-accent/8 px-2 py-1 text-[11px] leading-relaxed text-accent">
              验收标准：{task.acceptance}
            </p>
          ) : null}
        </div>
      ) : null}

      {!done ? (
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          {task.status !== "doing" ? (
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => onStatus("doing")}>
              开始做
            </Button>
          ) : null}
          <div className="flex items-center gap-1">
            <div className="w-20">
              <NumberInput value={hours} onChange={setHours} min={0} max={100} suffix="h" />
            </div>
            <Button
              size="sm"
              disabled={busy}
              onClick={() => onStatus("done", hours === "" ? undefined : hours)}
            >
              完成
            </Button>
          </div>
          {overdue ? (
            <Button size="sm" variant="outline" disabled={busy} onClick={() => onReschedule(nextFriday())}>
              改到本周五
            </Button>
          ) : null}
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => onStatus("dropped")}>
            放弃
          </Button>
        </div>
      ) : task.actualHours !== null ? (
        <p className="mt-1 text-[11px] text-ok">
          实际用了 {task.actualHours} 小时
          {task.actualHours > task.estHours * 1.5
            ? "（比预估多不少，后续同类任务会自动上调预估）"
            : task.actualHours < task.estHours * 0.6
              ? "（比预估快，后续会适当加量）"
              : ""}
        </p>
      ) : null}
    </div>
  );
}
