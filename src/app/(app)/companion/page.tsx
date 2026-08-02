import { ComingSoon } from "@/components/shell/coming-soon";

export default function CompanionPage() {
  return (
    <ComingSoon
      title="AI 伙伴"
      loop="feedback"
      phase={6}
      intro="长期陪伴而非一次性工具。它记得你的偏好、你上次卡在哪、你为什么出发，也会在你想放弃的时候先肯定过程再谈方法。"
      items={[
        "人格风格可选：教练（推动型）/ 朋友（陪伴型）/ 导师（点拨型）",
        "长期记忆可查、可改、可删——记忆是你的资产，不是系统的黑箱",
        "情绪识别：察觉挫败与焦虑信号时先做支持性回应，再谈方法",
        "目标监督与阶段性回访，主动发起而不是等你想起来",
        "防过度依赖：部分决策类问题 AI 会先反问，引导你自己想清楚再给参考",
      ]}
    />
  );
}
