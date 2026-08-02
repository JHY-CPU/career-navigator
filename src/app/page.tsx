"use client";

/**
 * 首页 / 登录页
 *
 * 演示优先：三个人设卡片一键进入，不用注册也不用填表。
 * 同时提供真实注册入口，证明账号体系是完整的。
 */
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Button, Card, Spinner, Tag, LOOPS } from "@/components/ui/primitives";

interface Persona {
  key: string;
  displayName: string;
  tagline: string;
  stage: string;
  city: string;
  targetNote: string;
}

interface LlmStatus {
  provider: string;
  configured: boolean;
  degradedReason?: string;
}

export default function HomePage() {
  const router = useRouter();
  const [personas, setPersonas] = useState<Persona[]>([]);
  const [llm, setLlm] = useState<LlmStatus | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/auth/demo")
      .then((r) => r.json())
      .then((d) => setPersonas(d.personas ?? []))
      .catch(() => setError("人设列表加载失败"));

    fetch("/api/auth/me")
      .then((r) => r.json())
      .then((d) => {
        setLlm(d.llm ?? null);
        if (d.authenticated) router.replace("/dashboard");
      })
      .catch(() => {});
  }, [router]);

  async function enterAs(key: string) {
    setBusy(key);
    setError(null);
    try {
      const res = await fetch("/api/auth/demo", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ persona: key }),
      });
      const data = await res.json();
      if (!data.ok) throw new Error(data.error ?? "登录失败");
      router.push("/dashboard");
    } catch (e) {
      setError(e instanceof Error ? e.message : "登录失败");
      setBusy(null);
    }
  }

  return (
    <main className="mx-auto w-full max-w-5xl px-5 py-10 sm:py-16">
      <header>
        <div className="flex items-center gap-2">
          <span className="text-2xl">🧭</span>
          <span className="text-sm font-medium tracking-wide text-brand">
            启航 · AI 职业导航与终身学习伙伴
          </span>
        </div>
        <h1 className="mt-5 text-3xl font-bold leading-tight text-ink sm:text-4xl">
          从「被动就业」到「主动成长」
        </h1>
        <p className="mt-4 max-w-2xl leading-relaxed text-ink-2">
          它不只回答「我该学什么」，而是陪你把长期目标拆成这周能做完的事，
          在你想放弃的时候还记得你上次为什么出发。
        </p>

        <div className="mt-6 flex flex-wrap gap-2">
          {Object.entries(LOOPS).map(([key, l]) => (
            <span
              key={key}
              className="rounded-md px-2 py-1 text-xs"
              style={{
                color: l.color,
                background: `${l.color}14`,
                border: `1px solid ${l.color}2e`,
              }}
            >
              {l.label} · {l.desc}
            </span>
          ))}
        </div>
      </header>

      <section className="mt-10">
        <div className="mb-3 flex items-baseline justify-between">
          <h2 className="text-lg font-semibold text-ink">选一个身份直接体验</h2>
          <span className="text-xs text-ink-3">虚构人设，模拟数据</span>
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          {personas.length === 0
            ? Array.from({ length: 3 }).map((_, i) => (
                <Card key={i} className="h-44 animate-pulse" />
              ))
            : personas.map((p) => (
                <Card
                  key={p.key}
                  className="flex flex-col p-5 transition-colors hover:border-brand/50"
                >
                  <div className="flex-1">
                    <div className="flex items-center justify-between">
                      <h3 className="font-semibold text-ink">{p.displayName}</h3>
                      <Tag>{p.city}</Tag>
                    </div>
                    <p className="mt-1 text-xs text-brand">{p.tagline}</p>
                    <p className="mt-3 text-sm leading-relaxed text-ink-2">
                      {p.targetNote}
                    </p>
                  </div>
                  <Button
                    className="mt-4 w-full"
                    onClick={() => enterAs(p.key)}
                    disabled={busy !== null}
                  >
                    {busy === p.key ? <Spinner /> : null}
                    {busy === p.key ? "进入中" : "以此身份进入"}
                  </Button>
                </Card>
              ))}
        </div>

        {error ? (
          <p className="mt-4 text-sm text-danger" role="alert">
            {error}
          </p>
        ) : null}
      </section>

      <section className="mt-10 flex flex-wrap items-center justify-between gap-4 rounded-xl border border-border bg-surface/50 px-5 py-4">
        <div>
          <p className="text-sm text-ink">想用自己的信息试？</p>
          <p className="mt-0.5 text-xs text-ink-3">
            注册后走一遍引导，画像和路径都按你的真实情况生成
          </p>
        </div>
        <Button variant="outline" onClick={() => router.push("/register")}>
          注册账号
        </Button>
      </section>

      {llm ? (
        <p className="mt-6 text-xs text-ink-3">
          当前模型：<span className="font-mono">{llm.provider}</span>
          {llm.degradedReason ? ` · ${llm.degradedReason}` : " · 已接入"}
        </p>
      ) : null}
    </main>
  );
}
