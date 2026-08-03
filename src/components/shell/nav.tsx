"use client";

/**
 * 应用导航
 *
 * 每个入口标注它属于六大闭环的哪一环，让「技术闭环」在界面上可见，
 * 而不是只写在文档里。
 */
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { cx, LOOPS, type LoopKey } from "@/components/ui/primitives";

interface NavItem {
  href: string;
  label: string;
  icon: string;
  loop: LoopKey;
}

const NAV: NavItem[] = [
  { href: "/dashboard", label: "成长面板", icon: "📊", loop: "feedback" },
  { href: "/profile", label: "职业画像", icon: "🎯", loop: "perceive" },
  { href: "/trends", label: "趋势洞察", icon: "📈", loop: "cognize" },
  { href: "/path", label: "职业路径", icon: "🧭", loop: "decide" },
  { href: "/tasks", label: "任务看板", icon: "✅", loop: "execute" },
  { href: "/resources", label: "资源对接", icon: "🔗", loop: "execute" },
  { href: "/scenarios", label: "场景训练", icon: "🎭", loop: "generate" },
  { href: "/evidence", label: "成长证据链", icon: "📎", loop: "feedback" },
  { href: "/growth", label: "成长轨迹", icon: "🌱", loop: "feedback" },
  { href: "/companion", label: "AI 伙伴", icon: "💬", loop: "feedback" },
  { href: "/ethics", label: "隐私与伦理", icon: "🛡️", loop: "perceive" },
];

interface Me {
  authenticated: boolean;
  user?: { displayName: string; isDemo: boolean };
  llm?: { provider: string; configured: boolean; degradedReason?: string };
}

export function Nav() {
  const pathname = usePathname();
  const router = useRouter();
  const [me, setMe] = useState<Me | null>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    fetch("/api/auth/me")
      .then((r) => r.json())
      .then(setMe)
      .catch(() => {});
  }, [pathname]);

  async function logout() {
    await fetch("/api/auth/me", { method: "DELETE" });
    router.push("/");
  }

  return (
    <>
      {/* 移动端顶栏 */}
      <div className="flex items-center justify-between border-b border-border px-4 py-3 lg:hidden">
        <Link href="/dashboard" className="flex items-center gap-2 font-semibold">
          <span>🧭</span>
          <span className="text-sm">启航</span>
        </Link>
        <button
          onClick={() => setOpen((v) => !v)}
          className="rounded-md border border-border px-2 py-1 text-sm text-ink-2"
          aria-expanded={open}
          aria-label="切换导航菜单"
        >
          {open ? "关闭" : "菜单"}
        </button>
      </div>

      <aside
        className={cx(
          "border-border bg-surface/40 lg:block lg:w-56 lg:shrink-0 lg:border-r",
          open ? "block border-b" : "hidden"
        )}
      >
        <div className="hidden items-center gap-2 px-5 py-5 lg:flex">
          <span className="text-xl">🧭</span>
          <div>
            <p className="text-sm font-semibold leading-tight text-ink">启航</p>
            <p className="text-[11px] leading-tight text-ink-3">
              AI 职业导航伙伴
            </p>
          </div>
        </div>

        <nav className="px-2 pb-3 lg:pb-0" aria-label="主导航">
          {NAV.map((item) => {
            const active =
              pathname === item.href || pathname.startsWith(`${item.href}/`);
            const loop = LOOPS[item.loop];
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setOpen(false)}
                className={cx(
                  "group mb-0.5 flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm transition-colors",
                  active
                    ? "bg-brand/12 text-brand"
                    : "text-ink-2 hover:bg-surface-2 hover:text-ink"
                )}
              >
                <span className="text-base">{item.icon}</span>
                <span className="flex-1">{item.label}</span>
                <span
                  className="rounded px-1 text-[10px] opacity-60 group-hover:opacity-100"
                  style={{ color: loop.color, background: `${loop.color}14` }}
                  title={`${loop.label}层 · ${loop.desc}`}
                >
                  {loop.label}
                </span>
              </Link>
            );
          })}
        </nav>

        {me?.authenticated && me.user ? (
          <div className="mt-2 border-t border-border px-4 py-3 lg:mt-4">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="truncate text-sm text-ink">{me.user.displayName}</p>
                <p className="text-[11px] text-ink-3">
                  {me.user.isDemo ? "演示账号" : "个人账号"}
                </p>
              </div>
              <button
                onClick={logout}
                className="shrink-0 text-xs text-ink-3 hover:text-danger"
              >
                退出
              </button>
            </div>
            {me.llm && !me.llm.configured ? (
              <p className="mt-2 rounded-md bg-accent/10 px-2 py-1.5 text-[11px] leading-snug text-accent">
                降级模式运行中：未配置模型 Key，内容来自本地兜底数据
              </p>
            ) : null}
          </div>
        ) : null}
      </aside>
    </>
  );
}
