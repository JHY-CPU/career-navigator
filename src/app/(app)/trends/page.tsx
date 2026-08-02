"use client";

/**
 * 趋势洞察
 *
 * 所有数字都由本地知识图谱算出，不经过大模型——数值确定、可复现。
 * 大模型只在「解读」环节参与，不参与计算。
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
  cx,
} from "@/components/ui/primitives";
import { RiskScatter } from "@/components/charts/scatter";
import { DIMENSION_MAP, type DimensionKey } from "@/lib/domain/dimensions";

interface RoleTrend {
  id: string;
  name: string;
  family: string;
  summary: string;
  demandIndex: number;
  demandTrend: number;
  salaryP50: number | null;
  aiRisk: number;
  irreplaceability: number;
  sourceNote: string | null;
  openings: number;
}

interface SkillTrend {
  id: string;
  name: string;
  dimension: DimensionKey;
  summary: string;
  demandIndex: number;
  supplyIndex: number;
  gap: number;
  halfLifeMonths: number;
  aiLeverage: number;
  requiredBy: number;
  myScore: number | null;
}

interface DecayWarning {
  skillId: string;
  skillName: string;
  halfLifeMonths: number;
  monthsSinceAssessed: number;
  score: number;
  decayedScore: number;
  urgency: "high" | "medium" | "low";
}

interface TrendsData {
  roles: RoleTrend[];
  skills: SkillTrend[];
  families: Array<{
    family: string;
    roleCount: number;
    avgDemandTrend: number;
    avgAiRisk: number;
    openings: number;
  }>;
  decay: DecayWarning[];
  me: { roleId: string | null; roleName: string | null };
  disclaimer: string;
}

export default function TrendsPage() {
  const router = useRouter();
  const [data, setData] = useState<TrendsData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<"roles" | "skills">("roles");

  useEffect(() => {
    fetch("/api/trends")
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

  if (error) return <div className="p-6"><Empty title={error} /></div>;
  if (!data) {
    return (
      <div className="flex h-64 items-center justify-center gap-2 text-ink-3">
        <Spinner />
        <span className="text-sm">分析趋势数据</span>
      </div>
    );
  }

  const rising = data.roles.filter((r) => r.demandTrend > 0.1).slice(0, 4);
  const shrinking = [...data.roles]
    .sort((a, b) => a.demandTrend - b.demandTrend)
    .filter((r) => r.demandTrend < -0.05)
    .slice(0, 4);
  const topGaps = data.skills.slice(0, 8);
  const shortHalfLife = [...data.skills]
    .sort((a, b) => a.halfLifeMonths - b.halfLifeMonths)
    .slice(0, 6);

  return (
    <div className="mx-auto w-full max-w-6xl px-5 py-6">
      <header className="mb-5">
        <h1 className="text-xl font-bold text-ink">趋势洞察</h1>
        <p className="mt-1 max-w-3xl text-sm leading-relaxed text-ink-2">
          回答「我这条路还能走多久、该往哪偏」。
          所有数值由本地知识图谱直接计算，
          <strong className="text-ink">不经过大模型</strong>
          ——数字是确定的、可复现的、能追溯到具体数据的。
        </p>
      </header>

      {/* 岗位族概览 */}
      <div className="mb-5 grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {data.families.map((f) => (
          <Card key={f.family} className="px-3 py-2.5">
            <p className="text-xs text-ink-2">{f.family}</p>
            <p
              className="mt-1 font-mono text-lg font-semibold"
              style={{
                color:
                  f.avgDemandTrend > 0.05
                    ? "var(--color-ok)"
                    : f.avgDemandTrend < -0.03
                      ? "var(--color-danger)"
                      : "var(--color-ink-2)",
              }}
            >
              {f.avgDemandTrend > 0 ? "+" : ""}
              {Math.round(f.avgDemandTrend * 100)}%
            </p>
            <p className="text-[11px] text-ink-3">
              {f.roleCount} 岗 · 在招 {f.openings}
            </p>
          </Card>
        ))}
      </div>

      {/* 散点图 */}
      <Card className="mb-5">
        <CardHeader
          title="AI 替代风险 × 不可替代性"
          subtitle={
            data.me.roleName
              ? `★ 标记的是你的目标岗位「${data.me.roleName}」。右下角浅红区域是最危险的位置：容易被替代且不可替代性低`
              : "右下角浅红区域是最危险的位置：容易被替代且不可替代性低。设定目标岗位后会在图上高亮"
          }
          loop="cognize"
        />
        <CardBody>
          <RiskScatter
            points={data.roles.map((r) => ({
              name: r.name,
              aiRisk: r.aiRisk,
              irreplaceability: r.irreplaceability,
              family: r.family,
              demandTrend: r.demandTrend,
              highlight: r.id === data.me.roleId,
            }))}
          />
        </CardBody>
      </Card>

      {/* 涨跌对比 */}
      <div className="mb-5 grid gap-5 lg:grid-cols-2">
        <Card>
          <CardHeader title="需求在涨的岗位" loop="cognize" aside={<Tag tone="ok">扩张</Tag>} />
          <CardBody className="space-y-3">
            {rising.map((r) => (
              <RoleRow key={r.id} role={r} />
            ))}
          </CardBody>
        </Card>
        <Card>
          <CardHeader
            title="需求在收缩的岗位"
            loop="cognize"
            aside={<Tag tone="danger">收缩</Tag>}
          />
          <CardBody className="space-y-3">
            {shrinking.map((r) => (
              <RoleRow key={r.id} role={r} />
            ))}
          </CardBody>
        </Card>
      </div>

      {/* 技能半衰期预警 */}
      {data.decay.length > 0 ? (
        <Card className="mb-5">
          <CardHeader
            title="技能半衰期预警"
            subtitle="技能会过时。按半衰期折算，你这些技能的「当前有效分」已经低于当初的自评分——这是终身学习的具体含义"
            loop="cognize"
            aside={<Tag tone="warn">{data.decay.length} 项待复训</Tag>}
          />
          <CardBody>
            <div className="space-y-3">
              {data.decay.slice(0, 6).map((d) => (
                <div key={d.skillId}>
                  <div className="mb-1 flex items-baseline justify-between gap-2">
                    <span className="text-sm text-ink">{d.skillName}</span>
                    <span className="shrink-0 font-mono text-xs">
                      <span className="text-ink-3">{d.score}</span>
                      <span className="mx-1 text-ink-3">→</span>
                      <span
                        style={{
                          color:
                            d.urgency === "high"
                              ? "var(--color-danger)"
                              : "var(--color-accent)",
                        }}
                      >
                        {d.decayedScore}
                      </span>
                    </span>
                  </div>
                  <Progress
                    value={(d.decayedScore / Math.max(1, d.score)) * 100}
                    color={
                      d.urgency === "high"
                        ? "var(--color-danger)"
                        : "var(--color-accent)"
                    }
                  />
                  <p className="mt-0.5 text-[11px] text-ink-3">
                    半衰期 {d.halfLifeMonths} 个月，距上次评估
                    {d.monthsSinceAssessed} 个月
                  </p>
                </div>
              ))}
            </div>
          </CardBody>
        </Card>
      ) : null}

      {/* 技能缺口 / 岗位明细切换 */}
      <Card>
        <CardHeader
          title={tab === "roles" ? "全部岗位" : "技能供需缺口"}
          subtitle={
            tab === "roles"
              ? "需求热度、薪资中位数与在招数量"
              : "需求指数减供给指数。缺口越大，说明市场越缺这个能力"
          }
          loop="cognize"
          aside={
            <div className="flex gap-1">
              <button
                onClick={() => setTab("roles")}
                className={cx(
                  "rounded-md border px-2 py-1 text-xs",
                  tab === "roles"
                    ? "border-brand bg-brand/12 text-brand"
                    : "border-border text-ink-3"
                )}
              >
                岗位
              </button>
              <button
                onClick={() => setTab("skills")}
                className={cx(
                  "rounded-md border px-2 py-1 text-xs",
                  tab === "skills"
                    ? "border-brand bg-brand/12 text-brand"
                    : "border-border text-ink-3"
                )}
              >
                技能
              </button>
            </div>
          }
        />
        <CardBody>
          {tab === "roles" ? (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border text-left text-xs text-ink-3">
                    <th className="pb-2 pr-3 font-normal">岗位</th>
                    <th className="pb-2 pr-3 font-normal">需求</th>
                    <th className="pb-2 pr-3 font-normal">同比</th>
                    <th className="pb-2 pr-3 font-normal">薪资中位</th>
                    <th className="pb-2 pr-3 font-normal">AI 风险</th>
                    <th className="pb-2 font-normal">在招</th>
                  </tr>
                </thead>
                <tbody>
                  {data.roles.map((r) => (
                    <tr
                      key={r.id}
                      className={cx(
                        "border-b border-border/50",
                        r.id === data.me.roleId && "bg-accent/8"
                      )}
                    >
                      <td className="py-2 pr-3">
                        <span className="text-ink-2">{r.name}</span>
                        {r.id === data.me.roleId ? (
                          <span className="ml-1.5 text-[10px] text-accent">目标</span>
                        ) : null}
                      </td>
                      <td className="py-2 pr-3 font-mono text-xs text-ink-3">
                        {r.demandIndex}
                      </td>
                      <td
                        className="py-2 pr-3 font-mono text-xs"
                        style={{
                          color:
                            r.demandTrend > 0.05
                              ? "var(--color-ok)"
                              : r.demandTrend < -0.03
                                ? "var(--color-danger)"
                                : "var(--color-ink-3)",
                        }}
                      >
                        {r.demandTrend > 0 ? "+" : ""}
                        {Math.round(r.demandTrend * 100)}%
                      </td>
                      <td className="py-2 pr-3 font-mono text-xs text-ink-3">
                        {r.salaryP50 ? `${(r.salaryP50 / 1000).toFixed(0)}k` : "—"}
                      </td>
                      <td className="py-2 pr-3 font-mono text-xs text-ink-3">
                        {Math.round(r.aiRisk * 100)}%
                      </td>
                      <td className="py-2 font-mono text-xs text-ink-3">
                        {r.openings}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="space-y-3">
              {topGaps.map((s) => (
                <div key={s.id}>
                  <div className="mb-1 flex flex-wrap items-baseline justify-between gap-2">
                    <span className="text-sm text-ink">
                      {s.name}
                      <span
                        className="ml-2 text-[11px]"
                        style={{ color: DIMENSION_MAP[s.dimension]?.color }}
                      >
                        {DIMENSION_MAP[s.dimension]?.short}
                      </span>
                    </span>
                    <span className="shrink-0 font-mono text-xs">
                      <span className="text-ink-3">
                        需求 {s.demandIndex} / 供给 {s.supplyIndex}
                      </span>
                      <span className="ml-2 text-accent">缺口 +{s.gap}</span>
                    </span>
                  </div>
                  <div className="relative h-1.5 overflow-hidden rounded-full bg-surface-2">
                    <div
                      className="absolute inset-y-0 left-0 rounded-full bg-info/50"
                      style={{ width: `${s.supplyIndex}%` }}
                    />
                    <div
                      className="absolute inset-y-0 rounded-full bg-accent"
                      style={{
                        left: `${s.supplyIndex}%`,
                        width: `${Math.max(0, s.gap)}%`,
                      }}
                    />
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-ink-3">
                    <span>{s.requiredBy} 个岗位要求</span>
                    <span>·</span>
                    <span>半衰期 {s.halfLifeMonths} 个月</span>
                    {s.myScore !== null ? (
                      <>
                        <span>·</span>
                        <span className="text-brand">我 {s.myScore} 分</span>
                      </>
                    ) : (
                      <>
                        <span>·</span>
                        <span>我未评估</span>
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardBody>
      </Card>

      {/* 半衰期最短的技能 */}
      <Card className="mt-5">
        <CardHeader
          title="最需要周期性复训的技能"
          subtitle="半衰期越短，知识过时越快。这类技能不能学一次就丢，要排进长期计划"
          loop="cognize"
        />
        <CardBody>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {shortHalfLife.map((s) => (
              <div
                key={s.id}
                className="rounded-lg border border-border bg-surface-2/30 px-3 py-2"
              >
                <div className="flex items-baseline justify-between gap-2">
                  <span className="truncate text-xs text-ink-2">{s.name}</span>
                  <span className="shrink-0 font-mono text-xs text-danger">
                    {s.halfLifeMonths} 月
                  </span>
                </div>
                <p className="mt-0.5 text-[11px] leading-snug text-ink-3">
                  {s.summary}
                </p>
              </div>
            ))}
          </div>
        </CardBody>
      </Card>

      <div className="mt-5 flex flex-wrap gap-3">
        <Link href="/path">
          <Button>据此生成职业路径</Button>
        </Link>
      </div>

      <p className="mt-5 rounded-lg border border-border bg-surface-2/30 px-3 py-2 text-[11px] leading-relaxed text-ink-3">
        数据来源声明：{data.disclaimer}
      </p>
    </div>
  );
}

function RoleRow({ role }: { role: RoleTrend }) {
  const trend = Math.round(role.demandTrend * 100);
  return (
    <div className="rounded-lg border border-border bg-surface-2/30 px-3 py-2">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-sm text-ink">{role.name}</span>
        <span
          className="shrink-0 font-mono text-xs"
          style={{
            color: trend > 0 ? "var(--color-ok)" : "var(--color-danger)",
          }}
        >
          {trend > 0 ? "+" : ""}
          {trend}%
        </span>
      </div>
      <p className="mt-0.5 text-[11px] leading-snug text-ink-3">
        {role.sourceNote ?? role.summary}
      </p>
      <div className="mt-1.5 flex flex-wrap gap-1.5">
        <Tag>{role.family}</Tag>
        <Tag tone={role.aiRisk > 0.6 ? "danger" : role.aiRisk > 0.4 ? "warn" : "ok"}>
          AI 风险 {Math.round(role.aiRisk * 100)}%
        </Tag>
        {role.openings > 0 ? <Tag tone="info">在招 {role.openings}</Tag> : null}
      </div>
    </div>
  );
}
