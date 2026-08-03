"use client";

/**
 * 资源对接
 *
 * 这一页要让人看清三件事：数据来自哪里、外传了什么、匹配度怎么算的。
 * 「合规」不是文档里的一句话，是界面上能核对的东西。
 */
import { useEffect, useState } from "react";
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

interface Course {
  id: string;
  title: string;
  provider: string;
  kind: string;
  url: string;
  hours: number;
  level: string;
  isFree: boolean;
  rating: number | null;
  source: string;
  isSimulated: boolean;
}

interface Job {
  id: string;
  title: string;
  companyType: string;
  city: string;
  salaryMin: number | null;
  salaryMax: number | null;
  expYears: number;
  education: string | null;
  skillsRequired: string[];
  description: string;
  isRemote: boolean;
  postedAt: string;
  source: string;
  isSimulated: boolean;
  matchScore?: number;
  missingSkills?: string[];
}

interface ResourcesData {
  consentRequired: boolean;
  status: {
    courses: { active: string; remoteConfigured: boolean };
    jobs: { active: string; remoteConfigured: boolean };
  };
  outboundFields?: string[];
  queryKeywords?: string[];
  courses: Course[];
  coursesProvider?: string;
  coursesFellBack?: boolean;
  jobs: Job[];
  jobsProvider?: string;
  jobsFellBack?: boolean;
  userCity?: string | null;
  supplementedFromOtherCities?: number;
  certifications: Array<{
    id: string;
    name: string;
    issuer: string;
    valueIndex: number;
    costYuan: number | null;
    prepHours: number | null;
    isSimulated: boolean;
  }>;
  notice: string;
}

export default function ResourcesPage() {
  const router = useRouter();
  const [data, setData] = useState<ResourcesData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<"jobs" | "courses" | "certs">("jobs");

  useEffect(() => {
    fetch("/api/resources")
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

  if (error) return <div className="p-6"><Empty title={error} /></div>;
  if (!data) {
    return (
      <div className="flex h-64 items-center justify-center gap-2 text-ink-3">
        <Spinner />
        <span className="text-sm">查询资源</span>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-6xl px-5 py-6">
      <header className="mb-5">
        <h1 className="text-xl font-bold text-ink">资源对接</h1>
        <p className="mt-1 max-w-3xl text-sm leading-relaxed text-ink-2">
          按你的技能缺口去找课程和岗位。匹配度在本地计算，不外传你的技能数据
        </p>
      </header>

      {/* 数据来源与合规说明 */}
      <Card className="mb-5">
        <CardHeader
          title="数据来源与外传字段"
          subtitle="合规约束写在实现里而不只在文档里：外呼前经字段白名单过滤，每次调用记入审计日志"
          loop="execute"
        />
        <CardBody>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-lg border border-border bg-surface-2/30 px-3 py-2">
              <p className="text-xs text-ink-3">课程数据源</p>
              <p className="mt-0.5 text-sm text-ink-2">
                {data.coursesProvider ?? data.status.courses.active}
              </p>
              <div className="mt-1 flex flex-wrap gap-1">
                <Tag tone={data.status.courses.remoteConfigured ? "ok" : "neutral"}>
                  {data.status.courses.remoteConfigured
                    ? "已配置真实接口"
                    : "本地样本"}
                </Tag>
                {data.coursesFellBack ? <Tag tone="warn">远程失败已降级</Tag> : null}
              </div>
            </div>
            <div className="rounded-lg border border-border bg-surface-2/30 px-3 py-2">
              <p className="text-xs text-ink-3">岗位数据源</p>
              <p className="mt-0.5 text-sm text-ink-2">
                {data.jobsProvider ?? data.status.jobs.active}
              </p>
              <div className="mt-1 flex flex-wrap gap-1">
                <Tag tone={data.status.jobs.remoteConfigured ? "ok" : "neutral"}>
                  {data.status.jobs.remoteConfigured
                    ? "已配置真实接口"
                    : "本地样本"}
                </Tag>
                {data.jobsFellBack ? <Tag tone="warn">远程失败已降级</Tag> : null}
              </div>
            </div>
          </div>

          {data.queryKeywords && data.queryKeywords.length > 0 ? (
            <div className="mt-3">
              <p className="text-xs text-ink-3">
                本次查询实际外传的内容（仅这些）：
              </p>
              <div className="mt-1 flex flex-wrap gap-1">
                {data.queryKeywords.map((k) => (
                  <Tag key={k} tone="info">
                    {k}
                  </Tag>
                ))}
              </div>
            </div>
          ) : null}

          <p className="mt-3 rounded-lg border border-border bg-canvas/40 px-3 py-2 text-[11px] leading-relaxed text-ink-3">
            {data.notice}
          </p>
        </CardBody>
      </Card>

      {/* 切换 */}
      <div className="mb-4 flex gap-1.5">
        {[
          { key: "jobs" as const, label: `岗位机会 (${data.jobs.length})` },
          { key: "courses" as const, label: `学习资源 (${data.courses.length})` },
          { key: "certs" as const, label: `职业认证 (${data.certifications.length})` },
        ].map((t) => (
          <button
            key={t.key}
            onClick={() => setTab(t.key)}
            className={cx(
              "rounded-lg border px-3 py-1.5 text-sm transition-colors",
              tab === t.key
                ? "border-brand bg-brand/12 text-brand"
                : "border-border text-ink-3 hover:text-ink-2"
            )}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === "jobs" ? (
        <div className="space-y-3">
          {data.supplementedFromOtherCities ? (
            <p className="rounded-lg border border-info/25 bg-info/8 px-3 py-2 text-xs leading-relaxed text-info">
              {data.userCity ?? "你所在城市"}
              的同岗位样本较少，已补充 {data.supplementedFromOtherCities}{" "}
              条其他城市的机会。异地岗位下方标了城市，可结合你画像里「是否可换城市」一起看
            </p>
          ) : null}
          {data.jobs.length === 0 ? (
            <Card>
              <CardBody>
                <Empty
                  title="暂无匹配岗位"
                  hint="设定目标岗位后会按目标查询"
                  action={
                    <Link href="/onboarding">
                      <Button size="sm">设定目标岗位</Button>
                    </Link>
                  }
                />
              </CardBody>
            </Card>
          ) : (
            data.jobs.map((j) => <JobCard key={j.id} job={j} />)
          )}
        </div>
      ) : null}

      {tab === "courses" ? (
        <div className="grid gap-3 sm:grid-cols-2">
          {data.courses.length === 0 ? (
            <Card className="sm:col-span-2">
              <CardBody>
                <Empty title="暂无匹配资源" hint="需要先有技能缺口数据" />
              </CardBody>
            </Card>
          ) : (
            data.courses.map((c) => (
              <Card key={c.id} className="px-4 py-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    {c.url ? (
                      <a
                        href={c.url}
                        target="_blank"
                        rel="noreferrer noopener"
                        className="text-sm text-ink hover:text-brand hover:underline"
                      >
                        {c.title}
                      </a>
                    ) : (
                      <p className="text-sm text-ink">{c.title}</p>
                    )}
                    <p className="mt-0.5 text-[11px] text-ink-3">
                      {c.provider} · {c.hours} 小时 ·{" "}
                      {c.level === "intro" ? "入门" : c.level === "inter" ? "进阶" : "高级"}
                    </p>
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    {c.isFree ? <Tag tone="ok">免费</Tag> : <Tag tone="warn">付费</Tag>}
                    {c.isSimulated ? (
                      <span className="text-[10px] text-ink-3">模拟条目</span>
                    ) : null}
                  </div>
                </div>
              </Card>
            ))
          )}
        </div>
      ) : null}

      {tab === "certs" ? (
        <div className="space-y-3">
          <p className="rounded-lg border border-border bg-surface-2/30 px-3 py-2 text-xs leading-relaxed text-ink-3">
            认证不是必需品。系统按目标岗位所属岗位族推荐，并给出市场认可度与投入成本，
            由你自己判断值不值。
          </p>
          {data.certifications.map((c) => (
            <Card key={c.id} className="px-4 py-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="text-sm text-ink">{c.name}</p>
                  <p className="mt-0.5 text-[11px] text-ink-3">
                    颁发方：{c.issuer}
                    {c.isSimulated ? " · 模拟条目" : ""}
                  </p>
                </div>
                <div className="text-right text-[11px] text-ink-3">
                  {c.costYuan !== null ? <p>约 {c.costYuan} 元</p> : null}
                  {c.prepHours !== null ? <p>备考约 {c.prepHours} 小时</p> : null}
                </div>
              </div>
              <div className="mt-2">
                <div className="mb-1 flex justify-between text-[11px] text-ink-3">
                  <span>市场认可度</span>
                  <span className="font-mono">{c.valueIndex}</span>
                </div>
                <Progress value={c.valueIndex} color="var(--color-violet)" />
              </div>
            </Card>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function JobCard({ job }: { job: Job }) {
  const [expanded, setExpanded] = useState(false);
  const match = job.matchScore ?? 0;

  return (
    <Card className="px-4 py-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-sm font-medium text-ink">{job.title}</p>
            {job.isRemote ? <Tag tone="info">远程</Tag> : null}
            {job.isSimulated ? (
              <span className="text-[10px] text-ink-3">模拟数据</span>
            ) : null}
          </div>
          <p className="mt-0.5 text-[11px] text-ink-3">
            {job.companyType} · {job.city} · 经验 {job.expYears} 年
            {job.education ? ` · ${job.education}` : ""}
            {job.salaryMin && job.salaryMax
              ? ` · ${(job.salaryMin / 1000).toFixed(0)}-${(job.salaryMax / 1000).toFixed(0)}k`
              : ""}
          </p>
        </div>
        <div className="w-28 shrink-0">
          <div className="mb-1 flex justify-between text-[11px]">
            <span className="text-ink-3">匹配度</span>
            <span
              className="font-mono"
              style={{
                color:
                  match >= 70
                    ? "var(--color-ok)"
                    : match >= 40
                      ? "var(--color-accent)"
                      : "var(--color-danger)",
              }}
            >
              {match}%
            </span>
          </div>
          <Progress
            value={match}
            color={
              match >= 70
                ? "var(--color-ok)"
                : match >= 40
                  ? "var(--color-accent)"
                  : "var(--color-danger)"
            }
          />
        </div>
      </div>

      {job.missingSkills && job.missingSkills.length > 0 ? (
        <div className="mt-2">
          <p className="text-[11px] text-ink-3">
            未达 60 分门槛的技能（按差距排序，括号内为当前分）：
          </p>
          <div className="mt-1 flex flex-wrap gap-1">
            {job.missingSkills.map((s) => (
              <Tag key={s} tone="warn">
                {s}
              </Tag>
            ))}
          </div>
        </div>
      ) : (
        <p className="mt-2 text-[11px] text-ok">
          岗位要求的技能你都达到了 60 分门槛
        </p>
      )}

      <button
        onClick={() => setExpanded((v) => !v)}
        className="mt-2 text-[11px] text-ink-3 hover:text-ink"
      >
        {expanded ? "收起描述" : "查看岗位描述"}
      </button>
      {expanded ? (
        <p className="mt-1.5 rounded-lg bg-surface-2/40 px-3 py-2 text-xs leading-relaxed text-ink-2">
          {job.description}
        </p>
      ) : null}
    </Card>
  );
}
