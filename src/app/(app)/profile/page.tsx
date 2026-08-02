import { ComingSoon } from "@/components/shell/coming-soon";

export default function ProfilePage() {
  return (
    <ComingSoon
      title="职业画像"
      loop="perceive"
      phase={1}
      intro="采集你的兴趣、能力、经历与外部约束，形成能随时间迭代的动态画像。信息越完整，后面的路径和建议就越贴合你的真实情况。"
      items={[
        "六步引导：基础信息 / 教育背景 / 经历 / 兴趣测评（霍兰德 RIASEC 简版）/ 技能自评 / 目标与可投入时间",
        "简历粘贴后由大模型抽取成结构化字段，你可逐项确认修改，不直接采信模型结果",
        "持续信号采集：打卡、任务完成情况、对话中提到的新技能会自动回写画像",
        "画像完整度实时计算，并说明补哪一项对建议质量提升最大",
        "所有敏感字段在发往模型前经过脱敏管道处理",
      ]}
    />
  );
}
