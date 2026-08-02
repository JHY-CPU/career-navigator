import { ComingSoon } from "@/components/shell/coming-soon";

export default function TasksPage() {
  return (
    <ComingSoon
      title="任务看板"
      loop="execute"
      phase={4}
      intro="路径落到每天。任务看板、打卡、周计划，以及与学习和招聘平台的资源对接演示都在这里。"
      items={[
        "任务看板：待办 / 进行中 / 已完成，支持拖动与工时记录",
        "打卡与连续天数，情绪状态一并记录供陪伴层共情使用",
        "每周自动生成周计划，按你实际可投入时间排布，不做超载安排",
        "学习平台与招聘平台 API 对接演示：统一 adapter，默认走本地样本，合规前提下可切真实接口",
        "提醒中心：任务临期、技能半衰期到点、目标岗位出现新机会时主动提示",
      ]}
    />
  );
}
