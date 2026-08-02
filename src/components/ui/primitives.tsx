/**
 * 基础 UI 组件
 *
 * 刻意手写而不引入 shadcn/ui：初始化流程会拉一堆 radix 依赖，
 * 对技术小白的本地环境是额外风险点。这里只做项目真正用到的几个。
 */
import type { ReactNode, ButtonHTMLAttributes, HTMLAttributes } from "react";

function cx(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ");
}

export { cx };

// ── 卡片 ────────────────────────────────────────────────────
export function Card({
  className,
  children,
  ...rest
}: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cx(
        "rounded-xl border border-border bg-surface/70 backdrop-blur",
        className
      )}
      {...rest}
    >
      {children}
    </div>
  );
}

export function CardHeader({
  title,
  subtitle,
  aside,
  loop,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  aside?: ReactNode;
  /** 六大闭环角标 */
  loop?: LoopKey;
}) {
  return (
    <div className="flex items-start justify-between gap-4 border-b border-border px-5 py-4">
      <div className="min-w-0">
        <div className="flex items-center gap-2">
          <h2 className="truncate text-base font-semibold text-ink">{title}</h2>
          {loop ? <LoopBadge loop={loop} /> : null}
        </div>
        {subtitle ? (
          <p className="mt-1 text-sm leading-relaxed text-ink-2">{subtitle}</p>
        ) : null}
      </div>
      {aside ? <div className="shrink-0">{aside}</div> : null}
    </div>
  );
}

export function CardBody({
  className,
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  return <div className={cx("px-5 py-4", className)}>{children}</div>;
}

// ── 六大闭环角标 ────────────────────────────────────────────
export const LOOPS = {
  perceive: { label: "感知", color: "#60a5fa", desc: "用户状态采集" },
  cognize: { label: "认知", color: "#a78bfa", desc: "职业趋势分析" },
  decide: { label: "决策", color: "#2dd4bf", desc: "路径规划" },
  generate: { label: "生成", color: "#fbbf24", desc: "学习内容与建议" },
  execute: { label: "执行", color: "#4ade80", desc: "任务提醒与资源对接" },
  feedback: { label: "反馈", color: "#fb923c", desc: "效果评估与动态调整" },
} as const;

export type LoopKey = keyof typeof LOOPS;

export function LoopBadge({ loop }: { loop: LoopKey }) {
  const l = LOOPS[loop];
  return (
    <span
      title={`${l.label}层 · ${l.desc}`}
      className="shrink-0 rounded-md px-1.5 py-0.5 text-[11px] font-medium"
      style={{
        color: l.color,
        background: `${l.color}1a`,
        border: `1px solid ${l.color}33`,
      }}
    >
      {l.label}
    </span>
  );
}

// ── 按钮 ────────────────────────────────────────────────────
type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "ghost" | "outline" | "danger";
  size?: "sm" | "md";
};

export function Button({
  variant = "primary",
  size = "md",
  className,
  children,
  ...rest
}: ButtonProps) {
  const base =
    "inline-flex items-center justify-center gap-1.5 rounded-lg font-medium transition-colors " +
    "disabled:cursor-not-allowed disabled:opacity-50 " +
    "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand";
  const sizes = { sm: "px-2.5 py-1.5 text-sm", md: "px-4 py-2 text-sm" };
  const variants = {
    primary: "bg-brand text-canvas hover:bg-brand-2",
    ghost: "text-ink-2 hover:bg-surface-2 hover:text-ink",
    outline: "border border-border text-ink hover:bg-surface-2",
    danger: "bg-danger/15 text-danger border border-danger/30 hover:bg-danger/25",
  };
  return (
    <button
      className={cx(base, sizes[size], variants[variant], className)}
      {...rest}
    >
      {children}
    </button>
  );
}

// ── 标签 ────────────────────────────────────────────────────
export function Tag({
  children,
  tone = "neutral",
}: {
  children: ReactNode;
  tone?: "neutral" | "brand" | "warn" | "danger" | "ok" | "info";
}) {
  const tones = {
    neutral: "border-border bg-surface-2 text-ink-2",
    brand: "border-brand/30 bg-brand/10 text-brand",
    warn: "border-accent/30 bg-accent/10 text-accent",
    danger: "border-danger/30 bg-danger/10 text-danger",
    ok: "border-ok/30 bg-ok/10 text-ok",
    info: "border-info/30 bg-info/10 text-info",
  };
  return (
    <span
      className={cx(
        "inline-flex items-center rounded-md border px-2 py-0.5 text-xs",
        tones[tone]
      )}
    >
      {children}
    </span>
  );
}

// ── 加载与空态 ──────────────────────────────────────────────
export function Spinner({ className }: { className?: string }) {
  return (
    <span
      role="status"
      aria-label="加载中"
      className={cx(
        "inline-block size-4 animate-spin rounded-full border-2 border-current border-t-transparent",
        className
      )}
    />
  );
}

export function Empty({
  title,
  hint,
  action,
}: {
  title: string;
  hint?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 py-12 text-center">
      <p className="text-sm font-medium text-ink-2">{title}</p>
      {hint ? <p className="max-w-sm text-xs text-ink-3">{hint}</p> : null}
      {action ? <div className="mt-2">{action}</div> : null}
    </div>
  );
}

// ── 进度条 ──────────────────────────────────────────────────
export function Progress({
  value,
  label,
  color = "var(--color-brand)",
}: {
  value: number;
  label?: string;
  color?: string;
}) {
  const pct = Math.max(0, Math.min(100, value));
  return (
    <div>
      {label ? (
        <div className="mb-1 flex justify-between text-xs text-ink-2">
          <span>{label}</span>
          <span className="font-mono">{Math.round(pct)}%</span>
        </div>
      ) : null}
      <div
        className="h-1.5 overflow-hidden rounded-full bg-surface-2"
        role="progressbar"
        aria-valuenow={Math.round(pct)}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <div
          className="h-full rounded-full transition-all duration-500"
          style={{ width: `${pct}%`, background: color }}
        />
      </div>
    </div>
  );
}
