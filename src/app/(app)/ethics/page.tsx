import { ComingSoon } from "@/components/shell/coming-soon";

export default function EthicsPage() {
  return (
    <ComingSoon
      title="隐私与伦理"
      loop="perceive"
      phase={7}
      intro="伦理设计做成可点击、可验证的面板，而不是写在文档里的承诺。你能亲手验证系统有没有偏见、传出去了什么数据。"
      items={[
        "偏见自检：把同一份画像的性别、年龄、院校层次、户籍翻转后重跑推荐，对比结果差异并出报告",
        "脱敏管道实况：查看每次模型调用实际传出的文本，确认敏感字段已被占位符替换",
        "审计日志：谁在什么时候调了哪个模型、传了哪几类数据、是否脱敏",
        "数据主权：一键导出全部数据为 JSON，一键彻底删除",
        "防过度依赖机制说明与使用时长提示，以及「建议仅供参考」的明确声明",
      ]}
    />
  );
}
