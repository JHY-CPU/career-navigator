"use client";

/**
 * 成长面板
 *
 * 阶段 0 先把「画像 + 基准对比 + 匹配度 + 差距」这条主线打通，
 * 学习进度与轨迹等模块在后续阶段接入。
 */
import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Card,
  CardHeader,
  CardBody,
  Progress,
  Spinner,
  Tag,
  Empty,
  Button,
} from "@/components/ui/primitives";
import { RadarChart } from "@/components/charts/radar";
import { DIMENSIONS, type Radar } from "@/lib/domain/dimensions";

interface SkillGap {
  skillId: string;
  skillName: string;
  current: number;
  bar: number;
  gap: number;
  marketGap: number;
  halfLifeMonths: number;
}

interface Summary {
  user: { displayName: string; isDemo: boolean };
  radar: Radar;
  assessed: string[];
  overall: number;
  targetRoleName: string | null;
  benchmark: Radar | null;
  match: {
    score: number;
    metCount: number;
    totalCount: number;
    breakdown: Array<{ skillName: string; achieved: number; weight: number }>;
  } | null;
  topGaps: SkillGap[];
  completeness: number;
  baseline: { label: string; radar: Radar } | null;
  profile: {
    stage: string | null;
    city: string | null;
    targetNote: string | null;
    constraints: Record<string, unknown>;
  } | null;
  activity: { checkins: number; tasks: Record<string, number> };
}

export default function DashboardPage() {
  const router = useRouter();
  const [data, setData] = useState<Summary | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/profile/summary")
      .then(async (r) => {
        if (r.status === 401) {
          router.replace("/");
          return null;
        }
        return r.json();
      })
      .then((d) => d && setData(d))
      .catch(() => setError("数据加载失败"));
  }, [router]);

  if (error) {
    return (
      <div className="p-6">
        <Empty title={error} hint="确认开发服务器仍在运行，然后刷新页面" />
      </div>
    );
  }

  if (!data) {
    return (
      <div className="flex h-64 items-center justify-center gap-2 text-ink-3">
        <Spinner />
        <span className="text-sm">加载画像数据</span>
      </div>
    );
  }

  const assessedSet = new Set(data.assessed ?? []);
  const unassessed = DIMENSIONS.filter((d) => !assessedSet.has(d.key));

  const series = [
    { name: "当前能力", data: data.radar, color: "#2dd4bf" },
    ...(data.benchmark
      ? [
          {
            name: `${data.targetRoleName ?? "目标岗位"}要求`,
            data: data.benchmark,
            color: "#fbbf24",
            dashed: true,
          },
        ]
      : []),
  ];

  return (
    <div className="mx-auto w-full max-w-6xl px-5 py-6">
      <header className="mb-6">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-xl font-bold text-ink">
            {data.user.displayName}的成长面板
          </h1>
          {data.user.isDemo ? <Tag tone="info">演示账号</Tag> : null}
          {data.profile?.city ? <Tag>{data.profile.city}</Tag> : null}
        </div>
        {data.profile?.targetNote ? (
          <p className="mt-2 max-w-3xl text-sm leading-relaxed text-ink-2">
            「{data.profile.targetNote}」
          </p>
        ) : null}
      </header>

      {/* 关键指标 */}
      <div className="mb-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <MetricCard
          label="综合能力分"
          value={data.overall}
          hint={
            unassessed.length > 0
              ? `仅按已评估的 ${data.assessed.length} 个维度加权；${unassessed
                  .map((d) => d.short)
                  .join("、")}尚未评估，未计入`
              : "八维加权，不可替代性与 AI 协作权重更高"
          }
        />
        <MetricCard
          label="岗位匹配度"
          value={data.match?.score ?? 0}
          hint={
            data.match
              ? `按达标进度加权计算；${data.match.totalCount} 项关键技能中有 ` +
                `${data.match.metCount} 项完全达标`
              : "尚未设定目标岗位"
          }
          color="var(--color-accent)"
        />
        <MetricCard
          label="画像完整度"
          value={Math.round(data.completeness * 100)}
          hint="信息越全，建议越准"
          color="var(--color-info)"
        />
        <MetricCard
          label="累计打卡"
          value={data.activity.checkins}
          suffix=" 天"
          hint="持续性比单周强度更重要"
          color="var(--color-ok)"
          isCount
        />
      </div>

      <div className="grid gap-5 lg:grid-cols-5">
        {/* 雷达图 */}
        <Card className="lg:col-span-3">
          <CardHeader
            title="能力雷达图"
            subtitle={
              data.benchmark
                ? `实线为当前能力，虚线为「${data.targetRoleName}」的岗位要求基准`
                : "设定目标岗位后可看到差距对比"
            }
            loop="perceive"
          />
          <CardBody>
            <RadarChart series={series} height={340} />
            {unassessed.length > 0 ? (
              <div className="mt-2 rounded-lg border border-border bg-surface-2/30 px-3 py-2">
                <p className="text-[11px] leading-relaxed text-ink-3">
                  以下维度还没有自评数据，图上显示为 0 但不代表能力为零，也未计入综合分：
                  <span className="text-ink-2">
                    {unassessed.map((d) => d.label).join("、")}
                  </span>
                  。
                  <Link href="/onboarding" className="ml-1 text-brand hover:underline">
                    去补自评
                  </Link>
                </p>
              </div>
            ) : null}
          </CardBody>
        </Card>

        {/* 优先补齐 */}
        <Card className="lg:col-span-2">
          <CardHeader
            title="优先补齐的技能"
            subtitle="按「岗位重要度 × 差距」排序"
            loop="decide"
          />
          <CardBody>
            {data.topGaps.length === 0 ? (
              <Empty title="暂无差距数据" hint="设定目标岗位后自动计算" />
            ) : (
              <ul className="space-y-3">
                {data.topGaps.map((g) => (
                  <li key={g.skillId}>
                    <div className="mb-1 flex items-baseline justify-between gap-2">
                      <span className="text-sm text-ink">{g.skillName}</span>
                      <span className="shrink-0 font-mono text-xs text-ink-3">
                        {g.current} / {g.bar}
                      </span>
                    </div>
                    <Progress
                      value={(g.current / g.bar) * 100}
                      color={
                        g.current / g.bar >= 1
                          ? "var(--color-ok)"
                          : g.current / g.bar >= 0.6
                            ? "var(--color-accent)"
                            : "var(--color-danger)"
                      }
                    />
                    <div className="mt-1 flex flex-wrap gap-1.5">
                      {g.marketGap > 20 ? (
                        <Tag tone="warn">市场缺口 +{g.marketGap}</Tag>
                      ) : null}
                      {g.halfLifeMonths <= 24 ? (
                        <Tag tone="danger">
                          半衰期 {g.halfLifeMonths} 个月，需周期复训
                        </Tag>
                      ) : null}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </CardBody>
        </Card>
      </div>

      {/* 匹配度构成 */}
      {data.match && data.match.breakdown.length > 0 ? (
        <Card className="mt-5">
          <CardHeader
            title="匹配度是怎么算出来的"
            subtitle="每项技能的达标率 × 岗位重要度。刻意不使用学历、年龄、性别、院校层次等因素"
            loop="cognize"
            aside={<Tag tone="brand">可解释</Tag>}
          />
          <CardBody>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {data.match.breakdown.slice(0, 9).map((b) => (
                <div
                  key={b.skillName}
                  className="rounded-lg border border-border bg-surface-2/40 px-3 py-2"
                >
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="truncate text-xs text-ink-2">
                      {b.skillName}
                    </span>
                    <span className="shrink-0 font-mono text-xs text-brand">
                      {b.achieved}%
                    </span>
                  </div>
                  <p className="mt-0.5 text-[11px] text-ink-3">
                    重要度 {b.weight.toFixed(2)}
                  </p>
                </div>
              ))}
            </div>
          </CardBody>
        </Card>
      ) : null}

      <div className="mt-5 flex flex-wrap gap-3">
        <Link href="/path">
          <Button>生成 3-5 年职业路径</Button>
        </Link>
        <Link href="/profile">
          <Button variant="outline">完善职业画像</Button>
        </Link>
      </div>
    </div>
  );
}

function MetricCard({
  label,
  value,
  hint,
  suffix = "",
  color = "var(--color-brand)",
  isCount = false,
}: {
  label: string;
  value: number;
  hint: string;
  suffix?: string;
  color?: string;
  isCount?: boolean;
}) {
  return (
    <Card className="px-4 py-3">
      <p className="text-xs text-ink-3">{label}</p>
      <p className="mt-1 font-mono text-2xl font-semibold" style={{ color }}>
        {value}
        <span className="text-sm">{suffix}</span>
      </p>
      {!isCount ? (
        <div className="mt-2">
          <Progress value={value} color={color} />
        </div>
      ) : null}
      <p className="mt-2 text-[11px] leading-snug text-ink-3">{hint}</p>
    </Card>
  );
}
