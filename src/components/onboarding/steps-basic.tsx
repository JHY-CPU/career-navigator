"use client";

/** 步骤 1-3：基础信息、教育背景、经历（含简历一键解析） */
import { useState } from "react";
import {
  Label,
  TextInput,
  NumberInput,
  TextArea,
  OptionGroup,
} from "@/components/ui/form";
import { Button, Tag, Spinner, Card } from "@/components/ui/primitives";
import { STAGE_LABELS, AGE_BANDS } from "@/lib/domain/onboarding";
import type { Draft, ExperienceDraft } from "./types";

type Setter = (patch: Partial<Draft>) => void;

export function StepBasic({ draft, set }: { draft: Draft; set: Setter }) {
  return (
    <div className="space-y-5">
      <div>
        <Label required hint="决定路径的起点与节奏">
          你现在处在哪个阶段
        </Label>
        <OptionGroup
          columns={2}
          value={draft.stage as never}
          onChange={(v) => set({ stage: v })}
          options={Object.entries(STAGE_LABELS).map(([value, label]) => ({
            value: value as never,
            label,
          }))}
        />
      </div>

      <div>
        <Label hint="只存区间不存精确年龄，且不参与匹配度打分——这是为了降低年龄偏见风险">
          年龄区间（可跳过）
        </Label>
        <OptionGroup
          columns={3}
          value={draft.ageBand as never}
          onChange={(v) => set({ ageBand: v })}
          options={AGE_BANDS.map((b) => ({ value: b as never, label: b }))}
        />
      </div>

      <div>
        <Label hint="用于匹配本地岗位机会与薪资参考">所在城市</Label>
        <TextInput
          value={draft.city}
          onChange={(v) => set({ city: v })}
          placeholder="杭州"
          max={30}
        />
      </div>
    </div>
  );
}

export function StepEducation({ draft, set }: { draft: Draft; set: Setter }) {
  return (
    <div className="space-y-5">
      <div className="rounded-lg border border-info/25 bg-info/8 px-3 py-2.5">
        <p className="text-xs leading-relaxed text-info">
          教育信息仅用于识别可迁移的专业基础。
          <strong>院校层次不参与岗位匹配度计算</strong>
          ，你可以留空——这是本系统规避学历偏见的具体做法之一。
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <Label>学历</Label>
          <OptionGroup
            columns={2}
            value={(draft.degree || null) as never}
            onChange={(v) => set({ degree: v })}
            options={[
              { value: "大专" as never, label: "大专" },
              { value: "本科在读" as never, label: "本科在读" },
              { value: "本科" as never, label: "本科" },
              { value: "硕士" as never, label: "硕士及以上" },
            ]}
          />
        </div>
        <div>
          <Label>专业</Label>
          <TextInput
            value={draft.major}
            onChange={(v) => set({ major: v })}
            placeholder="计算机科学与技术"
            max={50}
          />
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <Label>毕业年份</Label>
          <NumberInput
            value={draft.gradYear}
            onChange={(v) => set({ gradYear: v })}
            placeholder="2026"
            min={1970}
            max={2040}
          />
        </div>
        <div>
          <Label hint="可留空，不参与打分">院校层次（选填）</Label>
          <TextInput
            value={draft.schoolTier}
            onChange={(v) => set({ schoolTier: v })}
            placeholder="普通一本"
            max={20}
          />
        </div>
      </div>
    </div>
  );
}

interface ParseResult {
  extracted: Record<string, unknown>;
  matchedSkills: Array<{ skillId: string; skillName: string }>;
  unmatchedSkills: string[];
  notice: string;
  meta: { degraded: boolean; provider: string };
}

export function StepExperience({
  draft,
  set,
  llmAllowed,
}: {
  draft: Draft;
  set: Setter;
  llmAllowed: boolean;
}) {
  const [parsing, setParsing] = useState(false);
  const [parsed, setParsed] = useState<ParseResult | null>(null);
  const [parseError, setParseError] = useState<string | null>(null);

  function addExp() {
    set({
      experience: [
        ...draft.experience,
        { org_type: "", role: "", months: "", highlights: "" },
      ],
    });
  }

  function updateExp(i: number, patch: Partial<ExperienceDraft>) {
    const next = [...draft.experience];
    next[i] = { ...next[i], ...patch };
    set({ experience: next });
  }

  function removeExp(i: number) {
    set({ experience: draft.experience.filter((_, j) => j !== i) });
  }

  async function parseResume() {
    setParsing(true);
    setParseError(null);
    setParsed(null);
    try {
      const res = await fetch("/api/profile/parse-resume", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: draft.rawResume }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error ?? "解析失败");
      setParsed(data);
    } catch (e) {
      setParseError(e instanceof Error ? e.message : "解析失败");
    } finally {
      setParsing(false);
    }
  }

  /** 用户点「采纳」才写入草稿——模型不能替用户做决定 */
  function applyParsed() {
    if (!parsed) return;
    const ex = parsed.extracted as {
      stage?: string;
      city?: string;
      education?: {
        degree?: string;
        major?: string;
        grad_year?: number;
        school_tier?: string;
      };
      experience?: Array<{
        org_type: string;
        role: string;
        months: number;
        highlights: string[];
      }>;
    };

    const patch: Partial<Draft> = {};
    if (ex.stage) patch.stage = ex.stage;
    if (ex.city) patch.city = ex.city;
    if (ex.education?.degree) patch.degree = ex.education.degree;
    if (ex.education?.major) patch.major = ex.education.major;
    if (ex.education?.grad_year) patch.gradYear = ex.education.grad_year;
    if (ex.education?.school_tier) patch.schoolTier = ex.education.school_tier;
    if (ex.experience?.length) {
      patch.experience = ex.experience.map((e) => ({
        org_type: e.org_type,
        role: e.role,
        months: e.months,
        highlights: (e.highlights ?? []).join("\n"),
      }));
    }
    if (parsed.matchedSkills.length) {
      // 抽到的技能给一个保守初值，让用户自己在下一步调
      const skills = { ...draft.skills };
      for (const s of parsed.matchedSkills) {
        if (skills[s.skillId] === undefined) skills[s.skillId] = 40;
      }
      patch.skills = skills;
    }
    set(patch);
    setParsed(null);
  }

  return (
    <div className="space-y-5">
      <Card className="p-4">
        <Label hint="粘贴简历文本，模型会尝试抽成结构化字段。抽取结果需要你确认后才会填入表单">
          从简历快速填充（可选）
        </Label>
        <TextArea
          value={draft.rawResume}
          onChange={(v) => set({ rawResume: v })}
          placeholder="把简历内容粘贴到这里，或者直接跳过手工填写下面的表单"
          rows={5}
          max={20000}
        />
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            onClick={parseResume}
            disabled={parsing || draft.rawResume.trim().length < 20 || !llmAllowed}
          >
            {parsing ? <Spinner /> : null}
            {parsing ? "解析中" : "解析简历"}
          </Button>
          {!llmAllowed ? (
            <span className="text-[11px] text-accent">
              需先在隐私页授权「交由大模型处理」
            </span>
          ) : draft.rawResume.trim().length < 20 ? (
            <span className="text-[11px] text-ink-3">至少输入 20 字</span>
          ) : null}
        </div>

        {parseError ? (
          <p className="mt-2 text-xs text-danger" role="alert">
            {parseError}
          </p>
        ) : null}

        {parsed ? (
          <div className="mt-3 rounded-lg border border-accent/30 bg-accent/8 p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-accent">
                抽取结果（待你确认）
              </span>
              {parsed.meta.degraded ? <Tag tone="warn">降级模式</Tag> : null}
            </div>
            <pre className="mt-2 max-h-48 overflow-auto rounded bg-canvas/60 p-2 text-[11px] leading-relaxed text-ink-2">
              {JSON.stringify(parsed.extracted, null, 2)}
            </pre>
            {parsed.matchedSkills.length > 0 ? (
              <div className="mt-2">
                <p className="text-[11px] text-ink-3">识别到的技能：</p>
                <div className="mt-1 flex flex-wrap gap-1">
                  {parsed.matchedSkills.map((s) => (
                    <Tag key={s.skillId} tone="brand">
                      {s.skillName}
                    </Tag>
                  ))}
                </div>
              </div>
            ) : null}
            {parsed.unmatchedSkills.length > 0 ? (
              <p className="mt-2 text-[11px] text-ink-3">
                未收录的技能（不入库）：{parsed.unmatchedSkills.join("、")}
              </p>
            ) : null}
            <p className="mt-2 text-[11px] leading-relaxed text-ink-3">
              {parsed.notice}
            </p>
            <div className="mt-2 flex gap-2">
              <Button size="sm" onClick={applyParsed}>
                采纳并填入表单
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setParsed(null)}>
                忽略
              </Button>
            </div>
          </div>
        ) : null}
      </Card>

      <div>
        <div className="mb-2 flex items-center justify-between">
          <Label hint="实习、项目、社团经历都算。没有也可以直接下一步">
            工作与项目经历
          </Label>
          <Button size="sm" variant="outline" onClick={addExp}>
            + 添加一段
          </Button>
        </div>

        {draft.experience.length === 0 ? (
          <p className="rounded-lg border border-dashed border-border px-3 py-6 text-center text-xs text-ink-3">
            还没有添加经历
          </p>
        ) : (
          <div className="space-y-3">
            {draft.experience.map((e, i) => (
              <Card key={i} className="p-3">
                <div className="grid gap-2 sm:grid-cols-3">
                  <TextInput
                    value={e.org_type}
                    onChange={(v) => updateExp(i, { org_type: v })}
                    placeholder="机构类型，如互联网公司"
                    max={30}
                  />
                  <TextInput
                    value={e.role}
                    onChange={(v) => updateExp(i, { role: v })}
                    placeholder="角色，如前端开发"
                    max={40}
                  />
                  <NumberInput
                    value={e.months}
                    onChange={(v) => updateExp(i, { months: v })}
                    placeholder="时长"
                    min={0}
                    max={600}
                    suffix="个月"
                  />
                </div>
                <div className="mt-2">
                  <TextArea
                    value={e.highlights}
                    onChange={(v) => updateExp(i, { highlights: v })}
                    placeholder="做过什么、拿到什么结果，一行一条"
                    rows={2}
                  />
                </div>
                <div className="mt-1 flex justify-end">
                  <button
                    onClick={() => removeExp(i)}
                    className="text-xs text-ink-3 hover:text-danger"
                  >
                    删除这段
                  </button>
                </div>
              </Card>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
