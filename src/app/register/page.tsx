"use client";

/** 注册页：真实账号入口，带隐私授权说明 */
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button, Card, Spinner } from "@/components/ui/primitives";

export default function RegisterPage() {
  const router = useRouter();
  const [form, setForm] = useState({ displayName: "", email: "", password: "" });
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      const data = await res.json();
      if (!data.ok) throw new Error(data.error ?? "注册失败");
      router.push(data.next ?? "/dashboard");
    } catch (e) {
      setError(e instanceof Error ? e.message : "注册失败");
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto w-full max-w-md px-5 py-12">
      <Link href="/" className="text-sm text-ink-3 hover:text-ink">
        ← 返回首页
      </Link>

      <h1 className="mt-6 text-2xl font-bold text-ink">注册账号</h1>
      <p className="mt-2 text-sm leading-relaxed text-ink-2">
        数据全部存在你本机的数据库文件里。随时可以一键导出或彻底删除。
      </p>

      <Card className="mt-6 p-5">
        <form onSubmit={submit} className="space-y-4">
          <Field
            label="怎么称呼你"
            value={form.displayName}
            onChange={(v) => setForm({ ...form, displayName: v })}
            placeholder="小林"
            required
          />
          <Field
            label="邮箱"
            type="email"
            value={form.email}
            onChange={(v) => setForm({ ...form, email: v })}
            placeholder="you@example.com"
            required
          />
          <Field
            label="口令"
            type="password"
            value={form.password}
            onChange={(v) => setForm({ ...form, password: v })}
            placeholder="至少 8 位"
            hint="使用 scrypt 加盐哈希存储，明文不落库"
            required
          />

          <label className="flex cursor-pointer items-start gap-2 rounded-lg border border-border bg-surface-2/40 px-3 py-2.5">
            <input
              type="checkbox"
              checked={agreed}
              onChange={(e) => setAgreed(e.target.checked)}
              className="mt-0.5 size-4 accent-brand"
            />
            <span className="text-xs leading-relaxed text-ink-2">
              我知悉并同意：为生成职业建议，我的画像信息会在
              <strong className="text-ink">脱敏后</strong>
              发送给大模型处理（姓名、手机号、身份证等会被替换为占位符）。
              我可以在「隐私与伦理」页随时撤回授权、查看调用记录或删除全部数据。
            </span>
          </label>

          {error ? (
            <p className="text-sm text-danger" role="alert">
              {error}
            </p>
          ) : null}

          <Button
            type="submit"
            className="w-full"
            disabled={busy || !agreed}
          >
            {busy ? <Spinner /> : null}
            {busy ? "创建中" : agreed ? "创建账号" : "请先阅读并勾选授权"}
          </Button>
        </form>
      </Card>

      <p className="mt-4 text-center text-xs text-ink-3">
        只是想看效果？
        <Link href="/" className="ml-1 text-brand hover:underline">
          用演示人设直接进入
        </Link>
      </p>
    </main>
  );
}

function Field({
  label,
  value,
  onChange,
  type = "text",
  placeholder,
  hint,
  required,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  type?: string;
  placeholder?: string;
  hint?: string;
  required?: boolean;
}) {
  return (
    <label className="block">
      <span className="text-sm text-ink-2">{label}</span>
      <input
        type={type}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        required={required}
        className="mt-1.5 w-full rounded-lg border border-border bg-canvas px-3 py-2 text-sm text-ink
                   placeholder:text-ink-3 focus:border-brand focus:outline-none"
      />
      {hint ? <span className="mt-1 block text-[11px] text-ink-3">{hint}</span> : null}
    </label>
  );
}
