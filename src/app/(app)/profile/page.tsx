"use client";

/**
 * 职业画像页
 *
 * 展示当前画像 + 完整度构成 + 下一步最该补什么。
 * 完整度不只给个数字，而是逐项说明「补这个能带来什么」。
 */
import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Button,
  Card,
  CardHeader,
  CardBody,
  Progress,
  Spinner,
  Tag,
  Empty,
} from "@/components/ui/primitives";
import { RadarChart } from "@/components/charts/radar";
import { DIMENSIONS, type Radar } from "@/lib/domain/dimensions";
import { RIASEC_TYPES, type RiasecKey } from "@/lib/domain/riasec";
import { STAGE_LABELS } from "@/lib/domain/onboarding";

interface BreakdownItem {
  key: string;
  label: string;
  weight: number;
  filled: boolean;
  payoff: string;
}

interface ProfileData {
  profile: {
    stage: string | null;
    ageBand: string | null;
    city: string | null;
    education: Record<string, string | number | undefined>;
    experience: Array<{
      org_type?: string;
      role?: string;
      months?: number;
      highlights?: string[];
    }>;
    interests: Record<string, number>;
    constraints: Record<string, unknown>;
    targetRoleId: string | null;
    targetNote: string | null;
    completeness: number;
    skills: Record<string, number>;
    breakdown: BreakdownItem[];
    nextBest: BreakdownItem | null;
  };
  roles: Array<{ id: string; name: string }>;
  skills: Array<{ id: string; name: string; dimension: string }>;
}

export default function ProfilePage() {
  const router = useRouter();
  const [data, setData] = useState<ProfileData | null>(null);
  const [radar, setRadar] = useState<Radar | null>(null);
  const [benchmark, setBenchmark] = useState<Radar | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([
      fetch("/api/profile").then((r) => (r.status === 401 ? null : r.json())),
      fetch("/api/profile/summary").then((r) =>
        r.status === 401 ? null : r.json()
      ),
    ])
      .then(([p, s]) => {
        if (!p) {
          router.replace("/");
          return;
        }
        setData(p);
        if (s) {
          setRadar(s.radar);
          setBenchmark(s.benchmark);
        }
      })
      .catch(() => setError("加载失败"));
  }, [router]);

  if (error) {
    return (
      <div className="p-6">
        <Empty title={error} />
      </div>
    );
  }
  if (!data) {
    return (
      <div className="flex h-64 items-center justify-center gap-2 text-ink-3">
        <Spinner />
        <span className="text-sm">加载画像</span>
      </div>
    );
  }

  const p = data.profile;
  const targetRole = data.roles.find((r) => r.id === p.targetRoleId);
  const skillNames = new Map(data.skills.map((s) => [s.id, s.name]));
  const ratedSkills = Object.entries(p.skills).sort((a, b) => b[1] - a[1]);
  const hasInterests = Object.keys(p.interests).length > 0;

  return (
    <div className="mx-auto w-full max-w-6xl px-5 py-6">
      <header className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-ink">职业画像</h1>
          <p className="mt-1 text-sm text-ink-2">
            画像会随打卡、任务完成和场景训练结果持续迭代，不是填一次就定死的
          </p>
        </div>
        <Link href="/onboarding">
          <Button>编辑画像</Button>
        </Link>
      </header>

      {/* 完整度 */}
      <Card className="mb-5">
        <CardHeader
          title="画像完整度"
          subtitle="每一项的权重按「对建议质量的影响」设定，不是平均分配"
          loop="perceive"
          aside={
            <Tag tone={p.completeness >= 0.8 ? "ok" : "warn"}>
              {Math.round(p.completeness * 100)}%
            </Tag>
          }
        />
        <CardBody>
          <Progress value={p.completeness * 100} />
          {p.nextBest ? (
            <div className="mt-4 rounded-lg border border-accent/30 bg-accent/8 px-3 py-2.5">
              <p className="text-xs font-medium text-accent">
                下一步最该补：{p.nextBest.label}
              </p>
              <p className="mt-1 text-xs leading-relaxed text-ink-2">
                {p.nextBest.payoff}
              </p>
            </div>
          ) : (
            <div className="mt-4 rounded-lg border border-ok/30 bg-ok/8 px-3 py-2.5">
              <p className="text-xs text-ok">画像已完整，建议的准确度处于最佳状态</p>
            </div>
          )}

          <div className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            {p.breakdown.map((b) => (
              <div
                key={b.key}
                className="rounded-lg border border-border bg-surface-2/30 px-3 py-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs text-ink-2">{b.label}</span>
                  <span
                    className="shrink-0 text-[11px]"
                    style={{
                      color: b.filled ? "var(--color-ok)" : "var(--color-ink-3)",
                    }}
                  >
                    {b.filled ? "已填" : "待补"}
                  </span>
                </div>
                <p className="mt-1 text-[11px] leading-snug text-ink-3">
                  权重 {Math.round(b.weight * 100)}%
                </p>
              </div>
            ))}
          </div>
        </CardBody>
      </Card>

      <div className="grid gap-5 lg:grid-cols-2">
        {/* 雷达图 */}
        {radar ? (
          <Card>
            <CardHeader
              title="能力雷达图"
              subtitle={
                benchmark
                  ? `虚线为「${targetRole?.name ?? "目标岗位"}」要求基准`
                  : "设定目标岗位后显示基准对比"
              }
              loop="perceive"
            />
            <CardBody>
              <RadarChart
                height={320}
                series={[
                  { name: "当前能力", data: radar, color: "#2dd4bf" },
                  ...(benchmark
                    ? [
                        {
                          name: "岗位要求",
                          data: benchmark,
                          color: "#fbbf24",
                          dashed: true,
                        },
                      ]
                    : []),
                ]}
              />
            </CardBody>
          </Card>
        ) : null}

        {/* 基础信息 */}
        <Card>
          <CardHeader title="基础信息" loop="perceive" />
          <CardBody className="space-y-3">
            <Row
              label="职业阶段"
              value={
                p.stage
                  ? STAGE_LABELS[p.stage as keyof typeof STAGE_LABELS] ?? p.stage
                  : null
              }
            />
            <Row label="城市" value={p.city} />
            <Row label="年龄区间" value={p.ageBand} note="不参与匹配度计算" />
            <Row
              label="学历专业"
              value={
                [p.education.degree, p.education.major]
                  .filter(Boolean)
                  .join(" · ") || null
              }
            />
            <Row
              label="毕业年份"
              value={p.education.grad_year ? String(p.education.grad_year) : null}
            />
            <Row label="目标岗位" value={targetRole?.name ?? null} />
            <Row
              label="每周可投入"
              value={
                p.constraints.weekly_hours
                  ? `${p.constraints.weekly_hours} 小时`
                  : null
              }
            />
            <Row
              label="学习预算"
              value={
                p.constraints.budget_yuan !== undefined
                  ? `${p.constraints.budget_yuan} 元/月`
                  : null
              }
            />
            {p.targetNote ? (
              <div className="rounded-lg border border-border bg-surface-2/30 px-3 py-2">
                <p className="text-[11px] text-ink-3">你的想法</p>
                <p className="mt-1 text-sm leading-relaxed text-ink-2">
                  {p.targetNote}
                </p>
              </div>
            ) : null}
          </CardBody>
        </Card>
      </div>

      <div className="mt-5 grid gap-5 lg:grid-cols-2">
        {/* 技能自评 */}
        <Card>
          <CardHeader
            title="技能自评"
            subtitle={`已评 ${ratedSkills.length} 项`}
            loop="perceive"
          />
          <CardBody>
            {ratedSkills.length === 0 ? (
              <Empty
                title="还没有技能自评"
                hint="技能分是差距计算的直接输入，至少评 5 项"
                action={
                  <Link href="/onboarding">
                    <Button size="sm">去自评</Button>
                  </Link>
                }
              />
            ) : (
              <div className="space-y-2.5">
                {ratedSkills.map(([id, score]) => (
                  <div key={id}>
                    <div className="flex justify-between text-xs">
                      <span className="text-ink-2">{skillNames.get(id) ?? id}</span>
                      <span className="font-mono text-ink-3">{score}</span>
                    </div>
                    <Progress value={score} />
                  </div>
                ))}
              </div>
            )}
          </CardBody>
        </Card>

        {/* 兴趣与经历 */}
        <div className="space-y-5">
          <Card>
            <CardHeader
              title="兴趣倾向"
              subtitle="霍兰德简版，仅用于路线取舍加权，不作能力判断"
              loop="perceive"
            />
            <CardBody>
              {!hasInterests ? (
                <Empty title="还没做兴趣测评" hint="12 题，约 2 分钟" />
              ) : (
                <div className="space-y-2">
                  {(Object.keys(RIASEC_TYPES) as RiasecKey[])
                    .sort((a, b) => (p.interests[b] ?? 0) - (p.interests[a] ?? 0))
                    .map((k) => (
                      <div key={k}>
                        <div className="flex justify-between text-xs">
                          <span className="text-ink-2">
                            {RIASEC_TYPES[k].name}
                            <span className="ml-1.5 text-ink-3">
                              {RIASEC_TYPES[k].desc}
                            </span>
                          </span>
                          <span className="font-mono text-ink-3">
                            {p.interests[k] ?? 0}
                          </span>
                        </div>
                        <Progress value={p.interests[k] ?? 0} />
                      </div>
                    ))}
                </div>
              )}
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="经历" loop="perceive" />
            <CardBody>
              {p.experience.length === 0 ? (
                <Empty title="还没有添加经历" />
              ) : (
                <ul className="space-y-3">
                  {p.experience.map((e, i) => (
                    <li
                      key={i}
                      className="rounded-lg border border-border bg-surface-2/30 px-3 py-2"
                    >
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="text-sm text-ink">{e.role}</span>
                        <span className="shrink-0 text-[11px] text-ink-3">
                          {e.months} 个月
                        </span>
                      </div>
                      <p className="text-[11px] text-ink-3">{e.org_type}</p>
                      {e.highlights && e.highlights.length > 0 ? (
                        <ul className="mt-1.5 space-y-0.5">
                          {e.highlights.map((h, j) => (
                            <li key={j} className="text-xs text-ink-2">
                              · {h}
                            </li>
                          ))}
                        </ul>
                      ) : null}
                    </li>
                  ))}
                </ul>
              )}
            </CardBody>
          </Card>
        </div>
      </div>

      <p className="mt-6 text-[11px] leading-relaxed text-ink-3">
        八个能力维度：
        {DIMENSIONS.map((d) => `${d.label}（${d.desc}）`).join("；")}。
      </p>
    </div>
  );
}

function Row({
  label,
  value,
  note,
}: {
  label: string;
  value: string | null;
  note?: string;
}) {
  return (
    <div className="flex items-baseline justify-between gap-3 border-b border-border/60 pb-2 last:border-0">
      <span className="shrink-0 text-xs text-ink-3">
        {label}
        {note ? <span className="ml-1 text-[10px]">（{note}）</span> : null}
      </span>
      <span className="text-right text-sm text-ink-2">
        {value ?? <span className="text-ink-3">未填</span>}
      </span>
    </div>
  );
}
