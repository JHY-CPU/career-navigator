/**
 * 节奏相关的共享定义
 *
 * 单独一个模块是为了避免循环依赖：周计划生成器（tasks.ts）和
 * 周复盘（review.ts）都要用这些，两边互相 import 会成环。
 *
 * 更重要的是这里必须是唯一定义。阈值各写一套会导致复盘告诉用户
 * 「下周降载 30%」而周计划实际排出来没降——系统自己打自己的脸。
 */

export const ADAPT_THRESHOLDS = {
  /** 完成率低于此值触发降载 */
  lowCompletion: 0.5,
  /** 完成率高于此值触发加码 */
  highCompletion: 0.9,
  /** 降载后的容量系数 */
  downFactor: 0.7,
  /** 加码后的容量系数 */
  upFactor: 1.25,
  /** 少于这么多任务时样本不足，不做调整 */
  minSampleSize: 3,
} as const;

/** 取某天所在周的周一（YYYY-MM-DD） */
export function mondayOf(d = new Date()): string {
  const day = d.getDay(); // 0 = 周日
  const diff = day === 0 ? -6 : 1 - day;
  const monday = new Date(d);
  monday.setDate(d.getDate() + diff);
  return monday.toISOString().slice(0, 10);
}
