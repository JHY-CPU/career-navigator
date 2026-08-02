import { ComingSoon } from "@/components/shell/coming-soon";

export default function TrendsPage() {
  return (
    <ComingSoon
      title="趋势洞察"
      loop="cognize"
      phase={2}
      intro="基于职业发展知识图谱分析岗位需求变化、技能供需缺口与 AI 替代风险，回答「我现在这条路还能走多久、该往哪偏」。"
      items={[
        "岗位需求热度与同比变化，标注哪些岗位在扩张、哪些在收缩",
        "技能供需缺口排行：需求指数减供给指数，找出当前最稀缺的能力",
        "AI 替代风险与不可替代性双轴散点图，直观看到自己所在位置",
        "技能半衰期提示：半衰期短的技能需要周期性复训，系统会主动提醒",
        "所有数据明示为参考公开行业报告构造的模拟数据，不冒充真实统计",
      ]}
    />
  );
}
