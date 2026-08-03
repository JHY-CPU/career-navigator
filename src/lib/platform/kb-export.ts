/**
 * 知识库文档生成
 *
 * 把本地知识图谱导出成可直接上传到百宝箱知识库的 Markdown。
 *
 * 切分策略是这里最关键的决定：按「一个岗位一篇」而不是把 15 个岗位
 * 塞进一个大文件。RAG 检索的粒度就是文档粒度，一篇文档里混了 15 个
 * 岗位，检索「AI 应用工程师要什么技能」会把无关岗位的内容一起召回，
 * 稀释上下文。每篇控制在 800-1500 字，正好是一个语义完整的单元。
 *
 * 每篇开头都写明数据性质（模拟数据），这样即使被单独检索出来，
 * 模型也能看到这个前提，不会把构造的数字当成真实市场统计报给用户。
 */
import { all } from "@/lib/db/query";
import {
  DIMENSION_MAP,
  DIMENSION_WEIGHTS,
  type DimensionKey,
} from "@/lib/domain/dimensions";

export interface KbDoc {
  /** 文件名，不含目录 */
  filename: string;
  title: string;
  category: string;
  content: string;
  /** 字符数，用于评估切分粒度是否合理 */
  chars: number;
}

const DISCLAIMER =
  "> 数据性质说明：本文档中的需求指数、薪资区间、供需缺口等数值，" +
  "为参赛团队参考公开行业报告与招聘平台岗位描述自行构造的**模拟数据**，" +
  "用于演示分析逻辑，不代表真实市场统计结论。引用时请一并说明这一点。\n";

/** 一个岗位一篇 */
function roleDocs(): KbDoc[] {
  const roles = all<{
    id: string;
    name: string;
    family: string;
    level: number;
    summary: string | null;
    demand_index: number;
    demand_trend: number;
    salary_p25: number | null;
    salary_p50: number | null;
    salary_p75: number | null;
    ai_risk: number;
    irreplaceability: number;
    source_note: string | null;
  }>(`SELECT * FROM roles ORDER BY family, level`);

  return roles.map((r) => {
    const skills = all<{
      name: string;
      dimension: string;
      weight: number;
      bar: number;
      summary: string | null;
    }>(
      `SELECT s.name, s.dimension, rs.weight, rs.bar, s.summary
       FROM role_skills rs JOIN skills s ON s.id = rs.skill_id
       WHERE rs.role_id = ? ORDER BY rs.weight DESC, rs.bar DESC`,
      r.id
    );

    const inbound = all<{ from_name: string; kind: string; difficulty: number; typical_months: number; note: string | null }>(
      `SELECT r2.name AS from_name, t.kind, t.difficulty, t.typical_months, t.note
       FROM role_transitions t JOIN roles r2 ON r2.id = t.from_role_id
       WHERE t.to_role_id = ?`,
      r.id
    );

    const outbound = all<{ to_name: string; kind: string; difficulty: number; typical_months: number; note: string | null }>(
      `SELECT r2.name AS to_name, t.kind, t.difficulty, t.typical_months, t.note
       FROM role_transitions t JOIN roles r2 ON r2.id = t.to_role_id
       WHERE t.from_role_id = ?`,
      r.id
    );

    const jobs = all<{ title: string; company_type: string; city: string; salary_min: number | null; salary_max: number | null; exp_years: number }>(
      `SELECT title, company_type, city, salary_min, salary_max, exp_years
       FROM job_postings WHERE role_id = ? LIMIT 5`,
      r.id
    );

    const kindLabel: Record<string, string> = {
      promote: "晋升",
      lateral: "平移",
      pivot: "转型",
    };

    const lines = [
      `# ${r.name}`,
      "",
      DISCLAIMER,
      "",
      `**岗位族**：${r.family}　**层级**：L${r.level}`,
      "",
      r.summary ? `## 岗位概述\n\n${r.summary}\n` : "",
      "## 市场状况",
      "",
      `- 需求指数：${r.demand_index}（0-100，越高说明岗位需求越旺）`,
      `- 需求同比变化：${r.demand_trend > 0 ? "+" : ""}${Math.round(r.demand_trend * 100)}%`,
      r.salary_p50
        ? `- 薪资区间（月薪）：P25 ${Math.round((r.salary_p25 ?? 0) / 1000)}k / P50 ${Math.round(r.salary_p50 / 1000)}k / P75 ${Math.round((r.salary_p75 ?? 0) / 1000)}k`
        : "- 薪资区间：暂无数据",
      `- AI 替代风险：${Math.round(r.ai_risk * 100)}%（该岗位主要工作被 AI 替代的可能性）`,
      `- 不可替代性指数：${Math.round(r.irreplaceability * 100)}%（依赖人的判断、协作与责任承担的程度）`,
      r.source_note ? `- 趋势说明：${r.source_note}` : "",
      "",
      "## 能力要求",
      "",
      "| 技能 | 能力维度 | 权重 | 达标线 | 说明 |",
      "| --- | --- | --- | --- | --- |",
      ...skills.map(
        (s) =>
          `| ${s.name} | ${DIMENSION_MAP[s.dimension as DimensionKey]?.label ?? s.dimension} | ${s.weight} | ${s.bar} | ${s.summary ?? ""} |`
      ),
      "",
      `达标线含义：该技能自评达到这个分数才算满足本岗位的基本要求。权重越高的技能在岗位匹配度计算中占比越大。`,
      "",
    ];

    if (inbound.length > 0) {
      lines.push(
        "## 可以从哪些岗位转入",
        "",
        ...inbound.map(
          (t) =>
            `- **${t.from_name}** → 本岗位（${kindLabel[t.kind] ?? t.kind}，难度 ${t.difficulty}，典型耗时 ${t.typical_months} 个月）${t.note ? `：${t.note}` : ""}`
        ),
        ""
      );
    }

    if (outbound.length > 0) {
      lines.push(
        "## 可以转向哪些岗位",
        "",
        ...outbound.map(
          (t) =>
            `- 本岗位 → **${t.to_name}**（${kindLabel[t.kind] ?? t.kind}，难度 ${t.difficulty}，典型耗时 ${t.typical_months} 个月）${t.note ? `：${t.note}` : ""}`
        ),
        ""
      );
    }

    if (jobs.length > 0) {
      lines.push(
        "## 招聘样本",
        "",
        ...jobs.map(
          (j) =>
            `- ${j.title}｜${j.company_type}｜${j.city}｜经验 ${j.exp_years} 年｜${
              j.salary_min && j.salary_max
                ? `${Math.round(j.salary_min / 1000)}-${Math.round(j.salary_max / 1000)}k`
                : "薪资面议"
            }`
        ),
        "",
        "（以上为构造的模拟岗位样本，公司名只标注类型，不含真实企业信息。）",
        ""
      );
    }

    const content = lines.filter((l) => l !== "").join("\n");
    return {
      filename: `roles/${r.id}.md`,
      title: r.name,
      category: "岗位",
      content,
      chars: content.length,
    };
  });
}

/** 一个能力维度一篇，把该维度下的技能聚在一起 */
function dimensionDocs(): KbDoc[] {
  const dims = all<{ dimension: string }>(
    `SELECT DISTINCT dimension FROM skills ORDER BY dimension`
  );

  return dims.map((d) => {
    const meta = DIMENSION_MAP[d.dimension as DimensionKey];
    const skills = all<{
      id: string;
      name: string;
      category: string;
      summary: string | null;
      demand_index: number;
      supply_index: number;
      half_life_months: number;
      ai_leverage: number;
    }>(
      `SELECT id, name, category, summary, demand_index, supply_index,
              half_life_months, ai_leverage
       FROM skills WHERE dimension = ? ORDER BY (demand_index - supply_index) DESC`,
      d.dimension
    );

    const label = meta?.label ?? d.dimension;
    const skillNames = skills.map((s) => s.name);

    const lines = [
      `# 能力维度：${label}`,
      "",
      DISCLAIMER,
      "",
      meta?.desc ? `**维度含义**：${meta.desc}\n` : "",
      `**在综合能力分中的权重**：${DIMENSION_WEIGHTS[d.dimension as DimensionKey] ?? 1}\n`,
      // 摘要句刻意重复维度名并列出全部技能名。
      // 评估时发现「AI 协作力包含哪些技能」会被方法论篇抢走——
      // 那篇反复提到维度名，而维度篇自己正文里几乎不重复，
      // 检索时反而认不出自己。摘要句解决这个问题。
      `**${label}** 这个维度包含 ${skills.length} 项具体技能：${skillNames.join("、")}。` +
        `以下逐项说明每项技能的市场供需、知识半衰期、前置依赖与推荐学习资源。\n`,
      `> 关于 ${label} 在 AI 时代的战略意义，另见《AI 时代如何保持不可替代性》一篇。\n`,
      // 补口语化问法。真实用户不会照抄「AI 协作力」这种术语，
      // 会问「想让机器帮我干活得先学会什么」。这既帮关键词检索，
      // 也帮向量检索——同义表述本身就是有用的内容。
      d.dimension === "ai_collab"
        ? `> 也回答这些问题：想让机器帮我干活我得先学会什么、` +
          `怎么用好 AI 工具、和 AI 配合要会哪些东西、` +
          `让 AI 帮忙写东西需要什么本事。\n`
        : "",
      "## 本维度下的技能",
      "",
    ];

    for (const s of skills) {
      const prereqs = all<{ name: string }>(
        `SELECT s2.name FROM skill_prereqs p JOIN skills s2 ON s2.id = p.prereq_id
         WHERE p.skill_id = ?`,
        s.id
      );
      const courses = all<{ title: string; provider: string; kind: string; hours: number; is_free: number; url: string | null }>(
        `SELECT c.title, c.provider, c.kind, c.hours, c.is_free, c.url
         FROM skill_courses sc JOIN courses c ON c.id = sc.course_id
         WHERE sc.skill_id = ? ORDER BY sc.fit DESC LIMIT 3`,
        s.id
      );

      lines.push(
        `### ${s.name}`,
        "",
        s.summary ? `${s.summary}\n` : "",
        `- 市场需求指数：${s.demand_index}　供给指数：${s.supply_index}　供需缺口：${
          s.demand_index - s.supply_index > 0 ? "+" : ""
        }${s.demand_index - s.supply_index}`,
        `- 知识半衰期：${s.half_life_months} 个月（超过这个时长未复习，掌握程度按指数衰减折半）`,
        `- AI 杠杆度：${Math.round(s.ai_leverage * 100)}%（借助 AI 能放大这项能力产出的程度）`,
        prereqs.length > 0
          ? `- 前置技能：${prereqs.map((p) => p.name).join("、")}（建议先掌握这些再学本项）`
          : "- 前置技能：无",
        ""
      );

      if (courses.length > 0) {
        lines.push(
          `推荐学习资源：`,
          ...courses.map(
            (c) =>
              `- ${c.title}（${c.provider}，${c.kind}，约 ${c.hours} 小时，${
                c.is_free ? "免费" : "付费"
              }${c.url ? `，${c.url}` : ""}）`
          ),
          ""
        );
      }
    }

    const content = lines.filter((l) => l !== "").join("\n");
    return {
      filename: `dimensions/${d.dimension}.md`,
      title: meta?.label ?? d.dimension,
      category: "能力维度",
      content,
      chars: content.length,
    };
  });
}

/** 方法论文档：系统怎么算的，供智能体回答「为什么」类问题 */
function methodologyDocs(): KbDoc[] {
  const docs: Array<{ name: string; title: string; body: string }> = [
    {
      name: "matching",
      title: "岗位匹配度是怎么算的",
      body: `## 计算方式

岗位匹配度衡量「你当前的技能水平离目标岗位的要求还有多远」。

计算步骤：

1. 取出目标岗位要求的全部技能，每项技能有两个参数：**权重**（这项对该岗位有多重要）和**达标线**（达到多少分算满足要求）
2. 对每项技能，计算达成比例 = min(1, 你的自评分 ÷ 达标线)
3. 按权重加权平均，得到 0-100 的匹配度

举例：某岗位要求「提示词工程」（权重 1.5，达标线 70）和「RAG 与向量检索」（权重 1.2，达标线 75）。你的自评分分别是 48 和 12，则达成比例为 0.69 和 0.16，加权后匹配度约 45%。

## 为什么用部分计分而不是「达标才算」

如果按「达到 70 分才算 1 分、否则 0 分」的二元判定，48/70 和 8/70 会被同等对待，都记 0 分。这会让刚开始学的用户长期看到 0% 匹配度，既不准确也没有信息量——它无法区分「差一点」和「差很远」。

## 哪些字段不参与计算

**性别、年龄、院校层次、户籍一律不进入匹配度计算。** 系统甚至不采集性别与户籍字段。年龄区间与院校层次虽然会存储（用于展示与识别可迁移的专业基础），但不参与任何打分。

系统提供了可运行的偏见自检：把这些属性的取值逐一翻转后重跑匹配度、技能差距排序与路径召回，对比结果差异。差异应当为零。`,
    },
    {
      name: "path-generation",
      title: "职业路径是怎么生成的",
      body: `## 两段式生成

路径生成分成两段，这个分工是路径可信度的来源。

**第一段：知识图谱决定结构与数字。**
- 走哪些岗位：只走图谱中真实存在的转岗关系，不允许凭空生成岗位或晋升链
- 学习顺序：按技能前置依赖做拓扑分层（例如学 RAG 之前要先掌握提示词工程）
- 阶段时长：由「技能差距折算的工时 ÷ 用户每周可投入时间」算出，同时不短于该转岗的典型耗时的 60%、不长于 1.5 倍

**第二段：大模型只负责文字。**
- 阶段标题、目标描述、里程碑措辞、整体叙事
- 提示词中明确要求：阶段数量与时间范围已定，不得增删修改

## 为什么这样分工

如果让大模型直接产出路径结构，它会编造不存在的岗位晋升链，也会排出用户根本做不完的计划（比如无视每周只有 8 小时的约束）。只让它负责「怎么说」，产出就既个性化又不会失真。

## 阶段时长为什么有下限

能力养成有客观下限，不是把课刷完就等于胜任岗位。所以即使用户投入时间很多、理论上能很快学完，阶段时长也不会短于图谱给出的典型转岗耗时的 60%。

## 多阶段路径中同一技能的处理

一条路径经过多个岗位时，同一技能可能被多个岗位要求，且达标线不同。系统会逐阶段累积「已达成水平」并传递给下一阶段，从已达成水平开始计算差距。如果后续岗位的达标线低于已达成水平，该技能不会重复出现在后续阶段。`,
    },
    {
      name: "skill-decay",
      title: "技能半衰期与终身学习",
      body: `> 也回答这些问题：学过的东西过几年是不是就没用了、
> 技术更新这么快学了会不会白学、哪些东西学了能用很久、
> 需要一直重新学吗。

## 半衰期是什么

每项技能都有一个「知识半衰期」，表示多久之后掌握程度会衰减到原来的一半。这不是比喻，系统真的用它做计算：

当前有效分 = 自评分 × 0.5^(距上次评估的月数 ÷ 半衰期)

举例：某用户 11 个月前把「提示词工程」自评为 48 分，该技能半衰期为 18 个月。当前有效分 = 48 × 0.5^(11/18) ≈ 31 分。

## 不同技能的半衰期差异很大

- AI 工具与框架类：18-24 个月。工具迭代快，一年不碰基本要重学
- 编程语言与工程实践：30-48 个月。语法稳定，但生态和最佳实践在变
- 沟通、判断、业务理解类：96-120 个月。这类能力衰减最慢，也最不容易被 AI 替代

这个差异本身就是一条职业策略建议：把时间更多投在半衰期长的能力上，长期回报更高。
**衰减最慢的是沟通协作、复杂判断与业务领域理解这三类**，它们也恰好是最不容易被 AI 替代的能力。

## 系统如何使用它

- 距上次评估超过半衰期 25% 时开始预警
- 超过 50% 标为「建议复训」，超过 75% 标为「急需复训」
- 预警会出现在任务看板的提醒中心，也会影响周计划的任务推荐

这是「终身学习」这个概念在系统里的具体落地形式——不是一句口号，而是可计算、可提醒的机制。`,
    },
    {
      name: "ai-era-skills",
      title: "AI 时代如何保持不可替代性",
      body: `> 也回答这些问题：我这行以后会不会被机器人抢了饭碗、
> AI 会不会取代我的工作、我的岗位会被淘汰吗、
> 以后还需要人干这个吗、饭碗保不保得住。

## 不可替代性指数

系统为每个岗位标注了「AI 替代风险」和「不可替代性指数」两个维度。它们不是简单的互补关系：

- **AI 替代风险高、不可替代性低**：最危险的位置。工作内容以可标准化的执行为主
- **AI 替代风险高、不可替代性也高**：工作中大量环节可被 AI 加速，但最终判断和责任仍需人承担。这类岗位的正确策略是主动用 AI 提升产出，而不是抗拒
- **AI 替代风险低、不可替代性高**：涉及复杂协商、责任承担、跨领域判断的工作

## 八个能力维度中最关键的两个

系统的能力雷达图有八个维度，其中两个是针对 AI 时代专门设计的：

**AI 协作力**：包括提示词工程、RAG 与向量检索、Agent 与工具编排、AI 效果评测、AI 产出审校、人机分工判断。注意后三项——会用 AI 的人很多，能评测 AI 效果、能发现 AI 产出里的隐蔽错误、能判断哪些环节不该交给 AI 的人少得多。

**不可替代性**：包括复杂判断与取舍、业务领域理解、端到端负责、带人与给反馈、经验分享。这些能力的共同点是需要承担后果——AI 可以给建议，但无法承担决策责任。

## 一个具体的判断标准

区分「会用 AI」和「不可替代」的标准是：AI 给你一份看起来很专业的产出时，你能不能发现其中的问题。

举例：AI 分析用户流失数据后给出「新注册流程导致流失率上升 12%，建议回退」的结论，数据看起来很有说服力。但如果新流程只在 iOS 端灰度了 5% 的用户、灰度期恰好覆盖了一次大促（两组用户来源渠道完全不同）、两个留存数字没说明时间窗口口径——那么这个结论是不可用的。

AI 擅长把数字组织成看起来合理的叙述，而样本代表性、混杂因素、口径一致性这些必须由人来把关。这个把关能力就是不可替代性的核心。`,
    },
    {
      name: "privacy-ethics",
      title: "隐私保护与 AI 伦理设计",
      body: `> 也回答这些问题：我填的这些东西你们会不会拿去卖、
> 我的信息安全吗、数据会不会泄露、能不能删掉我的记录、
> 简历会被发给谁看。

## 授权机制

系统将数据用途拆成四类独立授权，用户可分别授权、随时撤回：

1. **存储职业画像**（必需）：不授权无法使用任何个性化功能
2. **交由大模型处理**（可选）：不授权仍可使用图谱分析、雷达图与任务管理
3. **对接第三方平台**（可选）：不授权则只展示本地样本数据
4. **本机使用统计**（可选）

授权拦截是硬性的：未授权「交由大模型处理」时，相关接口直接返回 403，不是提示后仍然调用。每次授权表态都追加一条新记录而非改写旧记录，授权历史完整可追溯。

## 脱敏管道

发往第三方模型的文本先经过脱敏处理，身份证号、手机号、银行卡号、邮箱、链接会被替换为占位符，模型返回后再还原。

系统如实说明局限：**中文姓名无法靠正则可靠识别**，只能替换用户在档案里登记过的姓名。如果用户在对话里提到其他人的姓名，不会被自动脱敏。声称能识别任意中文姓名是不诚实的。

## 防过度依赖

这是刻意设计的「不好用」：涉及职业选择的决策类问题（选哪个、要不要、值不值得、我是不是不适合），AI 会先反问帮用户想清楚决策条件，而不是直接替他做决定。

原因是职业决策的后果由用户承担。一个让人越来越离不开它的职业工具，对用户的长期成长是有害的。

系统还会统计单日对话轮次，超过 30 轮时提示：反复确认同一个决定通常不解决问题，去做一件小事验证更有效。

## 算法偏见防范

系统不采集性别与户籍字段。年龄区间与院校层次会存储用于展示，但**不进入匹配度计算、技能差距排序或路径召回**。

系统提供可运行的偏见自检功能：把性别、年龄区间、院校层次、户籍这些敏感属性的取值逐一翻转后，重跑匹配度、技能差距排序与路径召回三条链路，对比结果差异。差异应当为零。自检在数据库事务里临时改写属性、测量完立即回滚，不影响用户真实数据。

「我们不使用敏感属性」是个可以验证的断言，跑一遍就知道真假。这样做也能防止后续开发时有人不小心把这些字段引入计算逻辑——自检会立刻失败。

关于匹配度的具体计算方式，另见《岗位匹配度是怎么算的》一篇。

## 数据主权

用户可一键导出全部数据（原始记录而非摘要报告，JSON 格式），也可彻底删除。删除是真删（DELETE 而非置标记位），删完立即回查确认数据库中无残留。

AI 伙伴的长期记忆可查看、可编辑、可删除、可置顶。这不只是隐私要求——如果 AI 记错了一件事却改不掉，后面所有建议都会跟着偏。`,
    },
  ];

  return docs.map((d) => {
    const content = `# ${d.title}\n\n${DISCLAIMER}\n${d.body}\n`;
    return {
      filename: `methodology/${d.name}.md`,
      title: d.title,
      category: "方法论",
      content,
      chars: content.length,
    };
  });
}

/** 认证与学习资源清单 */
function resourceDocs(): KbDoc[] {
  const certs = all<{
    name: string;
    issuer: string;
    role_family: string;
    value_index: number;
    cost_yuan: number | null;
    prep_hours: number | null;
  }>(`SELECT * FROM certifications ORDER BY value_index DESC`);

  const certLines = [
    "# 职业认证参考",
    "",
    DISCLAIMER,
    "",
    "认证不是必需品。系统给出市场认可度与投入成本，由用户自己判断值不值。",
    "",
    "| 认证名称 | 颁发方 | 适用岗位族 | 市场认可度 | 费用 | 备考时长 |",
    "| --- | --- | --- | --- | --- | --- |",
    ...certs.map(
      (c) =>
        `| ${c.name} | ${c.issuer} | ${c.role_family} | ${c.value_index} | ${
          c.cost_yuan ? `${c.cost_yuan} 元` : "—"
        } | ${c.prep_hours ? `${c.prep_hours} 小时` : "—"} |`
    ),
    "",
    "（以上为构造的模拟数据，颁发方只标注类型不含真实机构名。）",
    "",
  ];

  const certContent = certLines.join("\n");

  return [
    {
      filename: "resources/certifications.md",
      title: "职业认证参考",
      category: "资源",
      content: certContent,
      chars: certContent.length,
    },
  ];
}

export function buildKbDocs(): KbDoc[] {
  return [
    ...methodologyDocs(),
    ...roleDocs(),
    ...dimensionDocs(),
    ...resourceDocs(),
  ];
}

export interface KbManifest {
  generatedAt: string;
  docCount: number;
  totalChars: number;
  avgChars: number;
  byCategory: Record<string, number>;
  /** 切分策略说明，随导出包一起交付 */
  chunkingStrategy: string;
  docs: Array<{ filename: string; title: string; category: string; chars: number }>;
}

export function buildKbManifest(docs: KbDoc[]): KbManifest {
  const byCategory: Record<string, number> = {};
  for (const d of docs) byCategory[d.category] = (byCategory[d.category] ?? 0) + 1;
  const totalChars = docs.reduce((s, d) => s + d.chars, 0);

  return {
    generatedAt: new Date().toISOString(),
    docCount: docs.length,
    totalChars,
    avgChars: Math.round(totalChars / docs.length),
    byCategory,
    chunkingStrategy:
      "按语义单元切分：一个岗位一篇、一个能力维度一篇、每个方法论主题一篇。" +
      "不把多个岗位合并到一个文件——RAG 的检索粒度就是文档粒度，" +
      "一篇混入多个岗位会让检索单个岗位时召回大量无关内容，稀释上下文。" +
      "每篇开头都写明数据为模拟性质，确保被单独检索出来时模型也能看到这个前提。",
    docs: docs.map((d) => ({
      filename: d.filename,
      title: d.title,
      category: d.category,
      chars: d.chars,
    })),
  };
}
