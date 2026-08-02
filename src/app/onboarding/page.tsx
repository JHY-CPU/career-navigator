"use client";

/**
 * onboarding 向导
 *
 * 每步独立保存，中途退出不丢数据。刻意允许跳过非必需步骤——
 * 强制填完 6 步会让人直接放弃，而不完整的画像仍然比没有画像好。
 */
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  Button,
  Card,
  CardBody,
  Spinner,
  Progress,
  Tag,
  cx,
} from "@/components/ui/primitives";
import {
  StepBasic,
  StepEducation,
  StepExperience,
} from "@/components/onboarding/steps-basic";
import {
  StepInterests,
  StepSkills,
  StepTarget,
} from "@/components/onboarding/steps-rest";
import {
  STEPS,
  emptyDraft,
  draftToPatch,
  type Draft,
  type RoleOption,
  type SkillOption,
  type StepKey,
} from "@/components/onboarding/types";
import { scoreRiasec } from "@/lib/domain/riasec";
import { RIASEC_QUESTIONS } from "@/lib/domain/riasec";

export default function OnboardingPage() {
  const router = useRouter();
  const [step, setStep] = useState(0);
  const [draft, setDraft] = useState<Draft>(emptyDraft());
  const [roles, setRoles] = useState<RoleOption[]>([]);
  const [skills, setSkills] = useState<SkillOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [llmAllowed, setLlmAllowed] = useState(false);
  const [completeness, setCompleteness] = useState(0);

  useEffect(() => {
    Promise.all([
      fetch("/api/profile").then((r) =>
        r.status === 401 ? null : r.json()
      ),
      fetch("/api/consent").then((r) => (r.status === 401 ? null : r.json())),
    ])
      .then(([p, c]) => {
        if (!p) {
          router.replace("/");
          return;
        }
        setRoles(p.roles ?? []);
        setSkills(p.skills ?? []);
        setLlmAllowed(c?.granted?.llm_processing === true);
        setCompleteness(p.profile?.completeness ?? 0);

        // 回填已有画像，支持中断后继续
        const pr = p.profile;
        if (pr) {
          setDraft((d) => ({
            ...d,
            stage: pr.stage ?? null,
            ageBand: pr.ageBand ?? null,
            city: pr.city ?? "",
            degree: pr.education?.degree ?? "",
            schoolTier: pr.education?.school_tier ?? "",
            major: pr.education?.major ?? "",
            gradYear: pr.education?.grad_year ?? "",
            experience: (pr.experience ?? []).map(
              (e: {
                org_type?: string;
                role?: string;
                months?: number;
                highlights?: string[];
              }) => ({
                org_type: e.org_type ?? "",
                role: e.role ?? "",
                months: e.months ?? "",
                highlights: (e.highlights ?? []).join("\n"),
              })
            ),
            skills: pr.skills ?? {},
            targetRoleId: pr.targetRoleId ?? null,
            targetNote: pr.targetNote ?? "",
            weeklyHours: pr.constraints?.weekly_hours ?? "",
            budget: pr.constraints?.budget_yuan ?? "",
            relocate: pr.constraints?.relocate ?? false,
            constraintNote: pr.constraints?.note ?? "",
            rawResume: pr.rawResume ?? "",
          }));
        }
      })
      .catch(() => setError("加载失败"))
      .finally(() => setLoading(false));
  }, [router]);

  const set = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }));
  const current = STEPS[step];

  async function saveStep(then: "next" | "finish" | "stay") {
    setSaving(true);
    setError(null);
    try {
      const patch = draftToPatch(draft, current.key as StepKey);

      // 兴趣测评单独换算成六维分数
      if (current.key === "interests") {
        const answered = Object.keys(draft.riasec).length;
        if (answered > 0) {
          patch.interests = scoreRiasec(draft.riasec);
        }
      }

      if (Object.keys(patch).length > 0) {
        const res = await fetch("/api/profile", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(patch),
        });
        const data = await res.json();
        if (!res.ok || !data.ok) throw new Error(data.error ?? "保存失败");
        setCompleteness(data.completeness ?? completeness);
      }

      if (then === "next") setStep((s) => Math.min(STEPS.length - 1, s + 1));
      if (then === "finish") router.push("/dashboard");
    } catch (e) {
      setError(e instanceof Error ? e.message : "保存失败");
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return (
      <div className="flex h-64 items-center justify-center gap-2 text-ink-3">
        <Spinner />
        <span className="text-sm">加载中</span>
      </div>
    );
  }

  const canProceed =
    current.key === "basic"
      ? draft.stage !== null
      : current.key === "target"
        ? draft.targetRoleId !== null && draft.weeklyHours !== ""
        : true;

  return (
    <main className="mx-auto w-full max-w-3xl px-5 py-8">
      <div className="flex items-center justify-between">
        <Link href="/dashboard" className="text-sm text-ink-3 hover:text-ink">
          ← 稍后再填
        </Link>
        <Tag tone={completeness >= 0.8 ? "ok" : "warn"}>
          画像完整度 {Math.round(completeness * 100)}%
        </Tag>
      </div>

      <h1 className="mt-5 text-2xl font-bold text-ink">完善你的职业画像</h1>
      <p className="mt-2 text-sm leading-relaxed text-ink-2">
        每一步都会单独保存，随时可以退出再回来。带
        <span className="mx-0.5 text-danger">*</span>
        的是生成路径必需的，其余可以跳过。
      </p>

      {/* 步骤指示 */}
      <div className="mt-6 flex gap-1">
        {STEPS.map((s, i) => (
          <button
            key={s.key}
            onClick={() => setStep(i)}
            className="group flex-1 text-left"
            title={s.hint}
          >
            <div
              className={cx(
                "h-1 rounded-full transition-colors",
                i < step
                  ? "bg-brand"
                  : i === step
                    ? "bg-brand/60"
                    : "bg-border group-hover:bg-ink-3"
              )}
            />
            <span
              className={cx(
                "mt-1.5 block text-[11px] transition-colors",
                i === step ? "text-brand" : "text-ink-3 group-hover:text-ink-2"
              )}
            >
              {s.title}
            </span>
          </button>
        ))}
      </div>

      <Card className="mt-5">
        <CardBody className="py-5">
          <h2 className="mb-1 text-base font-semibold text-ink">
            {current.title}
          </h2>
          <p className="mb-5 text-xs text-ink-3">{current.hint}</p>

          {current.key === "basic" ? <StepBasic draft={draft} set={set} /> : null}
          {current.key === "education" ? (
            <StepEducation draft={draft} set={set} />
          ) : null}
          {current.key === "experience" ? (
            <StepExperience draft={draft} set={set} llmAllowed={llmAllowed} />
          ) : null}
          {current.key === "interests" ? (
            <StepInterests draft={draft} set={set} />
          ) : null}
          {current.key === "skills" ? (
            <StepSkills
              draft={draft}
              set={set}
              skills={skills}
              targetRoleId={draft.targetRoleId}
            />
          ) : null}
          {current.key === "target" ? (
            <StepTarget draft={draft} set={set} roles={roles} />
          ) : null}
        </CardBody>
      </Card>

      {error ? (
        <p className="mt-3 text-sm text-danger" role="alert">
          {error}
        </p>
      ) : null}

      <div className="mt-5 flex items-center justify-between gap-3">
        <Button
          variant="ghost"
          onClick={() => setStep((s) => Math.max(0, s - 1))}
          disabled={step === 0 || saving}
        >
          上一步
        </Button>

        <div className="flex gap-2">
          {step < STEPS.length - 1 ? (
            <>
              <Button
                variant="outline"
                onClick={() => setStep((s) => s + 1)}
                disabled={saving}
              >
                跳过
              </Button>
              <Button onClick={() => saveStep("next")} disabled={saving || !canProceed}>
                {saving ? <Spinner /> : null}
                保存并继续
              </Button>
            </>
          ) : (
            <Button onClick={() => saveStep("finish")} disabled={saving || !canProceed}>
              {saving ? <Spinner /> : null}
              完成，去看我的画像
            </Button>
          )}
        </div>
      </div>

      {current.key === "interests" &&
      Object.keys(draft.riasec).length < RIASEC_QUESTIONS.length ? (
        <p className="mt-3 text-center text-[11px] text-ink-3">
          未作答的维度会按中位值计算，不影响其他功能
        </p>
      ) : null}
    </main>
  );
}
