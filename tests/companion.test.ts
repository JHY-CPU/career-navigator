/**
 * 情绪与决策分类器
 *
 * 这两个判断决定 AI 是先安抚还是先给方法、是直接回答还是先反问。
 * 判错的代价不对称：把受挫判成「有信心」会让用户在难受时被系统
 * 当成状态很好，体验是灾难性的；反过来只是稍显啰嗦。
 * 所以测试重点放在负面情绪不能漏、积极信号不能误判。
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import {
  detectEmotion,
  isDecisionQuestion,
  PERSONAS,
  MEMORY_KIND_LABELS,
  EMOTION_LABELS,
} from "../src/lib/domain/companion";

describe("情绪识别", () => {
  test("受挫：否定词与核心词之间插字也能识别", () => {
    // 曾经用 includes("没进展") 匹配，「没什么进展」漏掉了
    for (const s of [
      "感觉没什么进展",
      "没有太多起色",
      "学了两个月还是做不好",
      "又失败了",
      "想放弃了",
      "太难了坚持不下去",
      "感觉自己在退步",
      "浪费时间",
      "是不是我真的不行",
      "开始怀疑自己",
    ]) {
      assert.equal(detectEmotion(s), "frustrated", `应判为受挫：${s}`);
    }
  });

  test("焦虑", () => {
    for (const s of [
      "很怕被 AI 替代",
      "担心来不及了",
      "压力太大睡不着",
      "有点心慌",
      "怕失业",
    ]) {
      assert.equal(detectEmotion(s), "anxious", `应判为焦虑：${s}`);
    }
  });

  test("困惑", () => {
    for (const s of [
      "不知道该从哪里开始",
      "这两条路我该选哪个",
      "完全看不懂这个文档",
      "有点迷茫",
      "无从下手",
    ]) {
      assert.equal(detectEmotion(s), "confused", `应判为困惑：${s}`);
    }
  });

  test("积极：两种语序都要覆盖", () => {
    // 「通过了面试」和「面试通过了」中文里都常说
    for (const s of [
      "终于把部署搞定了",
      "通过了面试",
      "面试通过了",
      "拿到offer了",
      "这周有明显进展",
      "比之前快了不少",
      "顺利上线了",
    ]) {
      assert.equal(detectEmotion(s), "confident", `应判为有信心：${s}`);
    }
  });

  test("弱化词让「完成了」不算积极信号", () => {
    // 「只完成了一个任务」里的「完成了」不是积极的
    for (const s of ["只完成了一个任务", "才做完两个", "仅学了一点"]) {
      assert.notEqual(detectEmotion(s), "confident", `不应判为有信心：${s}`);
    }
  });

  test("负面情绪优先于积极信号", () => {
    // 判错成积极的代价远大于反过来
    const mixed = "这周只完成了两个任务里的一个，感觉自己没什么进展，是不是不适合转行";
    assert.equal(detectEmotion(mixed), "frustrated");
  });

  test("中性陈述不误判", () => {
    for (const s of [
      "今天学了一下 RAG",
      "帮我看看这个方案",
      "这周计划怎么排的",
      "RAG 是什么意思",
    ]) {
      assert.equal(detectEmotion(s), "neutral", `应判为中性：${s}`);
    }
  });

  test("空字符串与纯符号返回中性而不抛错", () => {
    for (const s of ["", "   ", "？？？", "\n\t"]) {
      assert.equal(detectEmotion(s), "neutral");
    }
  });

  test("每个情绪标签都有中文说明", () => {
    for (const tag of ["frustrated", "anxious", "confused", "confident", "neutral"]) {
      assert.ok(
        EMOTION_LABELS[tag as keyof typeof EMOTION_LABELS],
        `缺少标签：${tag}`
      );
    }
  });
});

describe("决策类问题识别", () => {
  test("识别需要用户自己决定的问题", () => {
    for (const s of [
      "我该选前端还是后端",
      "要不要辞职去读研",
      "这个证值不值得考",
      "帮我决定一下",
      "我是不是不适合做技术",
      "我到底该往哪个方向走",
      "Python 和 Java 哪个更适合入门",
      "该不该转行",
    ]) {
      assert.equal(isDecisionQuestion(s), true, `应识别为决策类：${s}`);
    }
  });

  test("普通问题不触发反问机制", () => {
    // 误判成决策类会让 AI 对着「RAG 是什么」也先反问，很烦人
    for (const s of [
      "RAG 是什么意思",
      "帮我看看这段代码",
      "今天完成了两个任务",
      "这周计划怎么排的",
      "介绍一下 Agent 编排",
    ]) {
      assert.equal(isDecisionQuestion(s), false, `不应识别为决策类：${s}`);
    }
  });

  test("空格不影响判断", () => {
    assert.equal(isDecisionQuestion("我 该 选 前端 还是 后端"), true);
  });
});

describe("人格定义", () => {
  test("三种人格齐全且各有受挫应对方式", () => {
    const keys = ["coach", "friend", "mentor"] as const;
    assert.equal(Object.keys(PERSONAS).length, 3);
    for (const k of keys) {
      const p = PERSONAS[k];
      assert.ok(p.name && p.icon && p.tagline, `${k} 缺少展示字段`);
      assert.ok(p.systemStyle.length > 20, `${k} 的风格描述过短`);
      assert.ok(p.onSetback.length > 15, `${k} 缺少受挫应对方式`);
    }
  });

  test("三种人格的受挫应对方式互不相同", () => {
    // 如果三种人格遇到挫败时反应一样，人格选择就是摆设
    const responses = Object.values(PERSONAS).map((p) => p.onSetback);
    assert.equal(new Set(responses).size, 3, "受挫应对不应重复");
  });

  test("记忆类型都有中文标签", () => {
    for (const k of ["preference", "fact", "goal", "emotion_pattern"]) {
      assert.ok(
        MEMORY_KIND_LABELS[k as keyof typeof MEMORY_KIND_LABELS],
        `缺少记忆类型标签：${k}`
      );
    }
  });
});
