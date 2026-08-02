import { ComingSoon } from "@/components/shell/coming-soon";

export default function PathPage() {
  return (
    <ComingSoon
      title="职业路径"
      loop="decide"
      phase={3}
      intro="把 3-5 年的长期目标拆成阶段、学习单元和这周能做完的具体任务。避免规划空泛化——每个任务都有可量化的验收标准。"
      items={[
        "两段式生成：先用知识图谱召回可行路线（受技能前置依赖与晋升链约束），再由大模型做个性化排序与叙事",
        "结构为 阶段 → 学习单元 → 实践任务，每个任务带验收标准与预估工时",
        "任何节点可改：调整目标或时间后只对受影响分支做局部重算，不推翻整条路径",
        "保留路径版本历史，可对比不同版本并回退",
        "每条建议附依据说明：用了画像的哪些字段、哪些趋势数据",
      ]}
    />
  );
}
