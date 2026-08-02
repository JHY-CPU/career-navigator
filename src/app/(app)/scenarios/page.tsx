import { ComingSoon } from "@/components/shell/coming-soon";

export default function ScenariosPage() {
  return (
    <ComingSoon
      title="场景训练"
      loop="generate"
      phase={5}
      intro="四个互动式职场场景，大模型扮演对手角色与你多轮对话，结束后给出四维评分与逐句反馈。练完的成绩会回写到能力雷达图。"
      items={[
        "远程异步协作：跨时区场景下处理阻塞，练习消除歧义的表达",
        "AI 辅助办公：其中一关是「AI 给了你一份有错的产出，请找出问题」，直指人的不可替代性",
        "跨岗位沟通：与产品、业务方在目标冲突下达成可执行结论",
        "结构化面试：目标岗位的针对性追问与压力测试",
        "评分含逐句反馈与改写示例，并把结果回写画像，形成训练→画像的闭环",
      ]}
    />
  );
}
