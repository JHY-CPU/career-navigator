/**
 * 未完成模块的占位页
 *
 * 明确写出这个模块属于哪一环、计划做什么、在第几阶段交付，
 * 这样中途演示时也能说清系统的完整设计，而不是留一个空白页。
 */
import { Card, CardBody, LoopBadge, type LoopKey } from "@/components/ui/primitives";

export function ComingSoon({
  title,
  loop,
  phase,
  intro,
  items,
}: {
  title: string;
  loop: LoopKey;
  phase: number;
  intro: string;
  items: string[];
}) {
  return (
    <div className="mx-auto w-full max-w-3xl px-5 py-8">
      <div className="flex items-center gap-2">
        <h1 className="text-xl font-bold text-ink">{title}</h1>
        <LoopBadge loop={loop} />
      </div>
      <p className="mt-3 leading-relaxed text-ink-2">{intro}</p>

      <Card className="mt-6">
        <CardBody>
          <div className="mb-3 flex items-center justify-between">
            <span className="text-sm font-medium text-ink">本模块规划内容</span>
            <span className="rounded-md bg-surface-2 px-2 py-0.5 text-xs text-ink-3">
              阶段 {phase} 交付
            </span>
          </div>
          <ul className="space-y-2">
            {items.map((it) => (
              <li key={it} className="flex gap-2 text-sm leading-relaxed text-ink-2">
                <span className="mt-2 size-1.5 shrink-0 rounded-full bg-ink-3" />
                <span>{it}</span>
              </li>
            ))}
          </ul>
        </CardBody>
      </Card>
    </div>
  );
}
