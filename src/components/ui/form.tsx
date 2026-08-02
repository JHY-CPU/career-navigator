"use client";

/** 表单控件：文本、选择、滑块、多选按钮组 */
import type { ReactNode } from "react";
import { cx } from "./primitives";

export function Label({
  children,
  hint,
  required,
}: {
  children: ReactNode;
  hint?: string;
  required?: boolean;
}) {
  return (
    <div className="mb-1.5">
      <span className="text-sm text-ink">
        {children}
        {required ? <span className="ml-0.5 text-danger">*</span> : null}
      </span>
      {hint ? (
        <p className="mt-0.5 text-[11px] leading-snug text-ink-3">{hint}</p>
      ) : null}
    </div>
  );
}

const inputBase =
  "w-full rounded-lg border border-border bg-canvas px-3 py-2 text-sm text-ink " +
  "placeholder:text-ink-3 focus:border-brand focus:outline-none";

export function TextInput({
  value,
  onChange,
  placeholder,
  type = "text",
  max,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  type?: string;
  max?: number;
}) {
  return (
    <input
      type={type}
      value={value}
      maxLength={max}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      className={inputBase}
    />
  );
}

export function NumberInput({
  value,
  onChange,
  placeholder,
  min,
  max,
  suffix,
}: {
  value: number | "";
  onChange: (v: number | "") => void;
  placeholder?: string;
  min?: number;
  max?: number;
  suffix?: string;
}) {
  return (
    <div className="relative">
      <input
        type="number"
        value={value}
        min={min}
        max={max}
        onChange={(e) =>
          onChange(e.target.value === "" ? "" : Number(e.target.value))
        }
        placeholder={placeholder}
        className={cx(inputBase, suffix && "pr-12")}
      />
      {suffix ? (
        <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-ink-3">
          {suffix}
        </span>
      ) : null}
    </div>
  );
}

export function TextArea({
  value,
  onChange,
  placeholder,
  rows = 4,
  max,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  rows?: number;
  max?: number;
}) {
  return (
    <div>
      <textarea
        value={value}
        rows={rows}
        maxLength={max}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className={cx(inputBase, "resize-y leading-relaxed")}
      />
      {max ? (
        <p className="mt-1 text-right text-[11px] text-ink-3">
          {value.length} / {max}
        </p>
      ) : null}
    </div>
  );
}

/** 单选按钮组：比原生 select 在移动端更好点 */
export function OptionGroup<T extends string>({
  options,
  value,
  onChange,
  columns = 2,
}: {
  options: Array<{ value: T; label: string; hint?: string }>;
  value: T | null;
  onChange: (v: T) => void;
  columns?: number;
}) {
  return (
    <div
      className="grid gap-2"
      style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
      role="radiogroup"
    >
      {options.map((o) => {
        const active = value === o.value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(o.value)}
            className={cx(
              "rounded-lg border px-3 py-2 text-left text-sm transition-colors",
              active
                ? "border-brand bg-brand/12 text-brand"
                : "border-border text-ink-2 hover:border-ink-3 hover:text-ink"
            )}
          >
            <span className="block">{o.label}</span>
            {o.hint ? (
              <span className="mt-0.5 block text-[11px] text-ink-3">{o.hint}</span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}

/** 分值滑块，带语义化档位说明 */
export function ScoreSlider({
  value,
  onChange,
  label,
  hint,
  levels,
}: {
  value: number;
  onChange: (v: number) => void;
  label: string;
  hint?: string;
  levels?: string[];
}) {
  const levelText = levels
    ? levels[Math.min(levels.length - 1, Math.floor((value / 100) * levels.length))]
    : undefined;

  return (
    <div>
      <div className="mb-1 flex items-baseline justify-between gap-2">
        <span className="text-sm text-ink">{label}</span>
        <span className="shrink-0 font-mono text-xs text-brand">
          {value}
          {levelText ? (
            <span className="ml-1.5 font-sans text-ink-3">{levelText}</span>
          ) : null}
        </span>
      </div>
      <input
        type="range"
        min={0}
        max={100}
        step={5}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        aria-label={label}
        className="w-full accent-brand"
      />
      {hint ? <p className="mt-0.5 text-[11px] text-ink-3">{hint}</p> : null}
    </div>
  );
}

/** 1-5 分李克特量表，用于兴趣测评 */
export function LikertScale({
  value,
  onChange,
  labels = ["很不符合", "不太符合", "一般", "比较符合", "非常符合"],
}: {
  value: number | null;
  onChange: (v: number) => void;
  labels?: string[];
}) {
  return (
    <div className="flex gap-1.5" role="radiogroup">
      {labels.map((lab, i) => {
        const score = i + 1;
        const active = value === score;
        return (
          <button
            key={score}
            type="button"
            role="radio"
            aria-checked={active}
            aria-label={lab}
            onClick={() => onChange(score)}
            className={cx(
              "flex-1 rounded-md border py-1.5 text-[11px] transition-colors",
              active
                ? "border-brand bg-brand/15 text-brand"
                : "border-border text-ink-3 hover:border-ink-3 hover:text-ink-2"
            )}
          >
            {lab}
          </button>
        );
      })}
    </div>
  );
}
