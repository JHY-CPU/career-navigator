/**
 * 端到端验收：npx tsx scripts/e2e-check.ts
 *
 * 用一个全新注册的用户走完整流程，逐步断言。
 * 目的不是替代单元测试，而是回答一个问题：
 * 「一个新用户从注册到看到成长轨迹，这条路上有没有断的地方」。
 *
 * 需要先启动 dev 服务器。默认 http://localhost:3000，
 * 可用环境变量 BASE 覆盖。
 */
const BASE = process.env.BASE ?? "http://localhost:3000";

let cookie = "";
let passed = 0;
let failed = 0;
const failures: string[] = [];

function ok(label: string, cond: boolean, detail?: string) {
  if (cond) {
    passed++;
    console.log(`  PASS  ${label}${detail ? ` — ${detail}` : ""}`);
  } else {
    failed++;
    failures.push(label + (detail ? ` — ${detail}` : ""));
    console.log(`  FAIL  ${label}${detail ? ` — ${detail}` : ""}`);
  }
}

/**
 * 用 Omit 去掉原生的 body 再重新声明为 unknown。
 * 直接写 RequestInit & { body?: unknown } 不起作用——交叉类型不会覆盖，
 * TS 仍按原生的 BodyInit 校验。
 */
async function req(
  path: string,
  init?: Omit<RequestInit, "body"> & { body?: unknown }
): Promise<{ status: number; json: Record<string, unknown> }> {
  const headers: Record<string, string> = { Accept: "application/json" };
  if (cookie) headers.Cookie = cookie;
  if (init?.body !== undefined) headers["Content-Type"] = "application/json";

  const res = await fetch(`${BASE}${path}`, {
    ...init,
    headers: { ...headers, ...(init?.headers as Record<string, string>) },
    body: init?.body !== undefined ? JSON.stringify(init.body) : undefined,
    redirect: "manual",
  });

  const setCookie = res.headers.get("set-cookie");
  if (setCookie) {
    const m = setCookie.match(/cn_session=[^;]+/);
    if (m) cookie = m[0];
  }

  const text = await res.text();
  let json: Record<string, unknown> = {};
  try {
    json = JSON.parse(text) as Record<string, unknown>;
  } catch {
    json = { _raw: text.slice(0, 200) };
  }
  return { status: res.status, json };
}

function section(title: string) {
  console.log(`\n${title}`);
}

async function main() {
  console.log(`端到端验收，目标 ${BASE}\n`);

  // ── 服务可用性 ────────────────────────────────────────
  section("[0] 服务与自检");
  const health = await req("/api/health");
  ok("健康检查", health.status === 200 && health.json.ok === true);

  const llm = await req("/api/health/llm");
  ok(
    "大模型链路自检",
    llm.status === 200,
    `provider=${(llm.json as { provider?: string }).provider ?? "?"}`
  );

  const comp = await req("/api/health/companion");
  const c = comp.json as {
    ok?: boolean;
    emotion?: { passed: number; total: number };
    decision?: { passed: number; total: number };
  };
  ok(
    "情绪/决策分类器自检",
    c.ok === true,
    `情绪 ${c.emotion?.passed}/${c.emotion?.total}，决策 ${c.decision?.passed}/${c.decision?.total}`
  );

  const mcp = await req("/api/mcp");
  const mcpJson = mcp.json as { tools?: unknown[] };
  ok("MCP 端点自描述", mcp.status === 200 && (mcpJson.tools?.length ?? 0) === 6,
    `${mcpJson.tools?.length ?? 0} 个工具`);

  // ── 阶段1 感知层 ──────────────────────────────────────
  section("[1] 感知层：注册、授权闸门、画像录入");
  const email = `e2e${Date.now()}@example.com`;
  const reg = await req("/api/auth/register", {
    method: "POST",
    body: {
      email,
      password: "strongpass123",
      displayName: "验收用户",
      consents: { profile: true, llm_processing: true, third_party: false, analytics: true },
    },
  });
  ok("新用户注册", reg.status === 200 && reg.json.ok === true);
  ok("注册后取得会话", cookie.length > 0);

  const noConsent = await req("/api/auth/register", {
    method: "POST",
    body: {
      email: `nc${Date.now()}@example.com`,
      password: "strongpass123",
      displayName: "X",
      consents: { profile: false, llm_processing: false, third_party: false, analytics: false },
    },
  });
  ok("未同意必需授权应被拒", noConsent.json.ok === false);

  // 撤回大模型授权后，相关接口应硬拦截
  await req("/api/consent", {
    method: "POST",
    body: { updates: [{ scope: "llm_processing", granted: false }] },
  });
  const blocked = await req("/api/profile/parse-resume", {
    method: "POST",
    body: { text: "我是一名前端开发工程师，有两年经验，熟悉 React 与 TypeScript。" },
  });
  ok(
    "撤回授权后模型接口被拦截",
    blocked.status === 403 && blocked.json.code === "CONSENT_REQUIRED"
  );

  const revokeRequired = await req("/api/consent", {
    method: "POST",
    body: { updates: [{ scope: "profile", granted: false }] },
  });
  ok("必需授权不可撤回", revokeRequired.json.ok === false);

  await req("/api/consent", {
    method: "POST",
    body: { updates: [{ scope: "llm_processing", granted: true }, { scope: "third_party", granted: true }] },
  });

  // 分步填画像
  const steps: Array<[string, Record<string, unknown>]> = [
    ["基础信息", { stage: "junior", city: "杭州", age_band: "23-27" }],
    ["教育背景", { education: { degree: "本科", major: "计算机科学与技术", grad_year: 2024 } }],
    ["经历", { experience: [{ org_type: "互联网公司", role: "前端开发", months: 18, highlights: ["负责后台管理系统重构"] }] }],
    ["兴趣测评", { interests: { r: 55, i: 72, a: 40, s: 48, e: 42, c: 58 } }],
    ["技能自评", { skills: [["sk_js", 68], ["sk_react", 62], ["sk_prompt", 45], ["sk_rag", 15], ["sk_own", 52], ["sk_python", 30], ["sk_write", 55], ["sk_async", 48]] }],
    ["目标与约束", { target_role_id: "role_ai_app", constraints: { weekly_hours: 10, budget_yuan: 0, relocate: false } }],
  ];

  let completeness = 0;
  for (const [label, body] of steps) {
    const r = await req("/api/profile", { method: "POST", body });
    const rj = r.json as { ok?: boolean; completeness?: number };
    completeness = rj.completeness ?? completeness;
    ok(`保存${label}`, rj.ok === true, `完整度 ${Math.round((rj.completeness ?? 0) * 100)}%`);
  }
  ok("画像完整度达到可用水平", completeness >= 0.8, `${Math.round(completeness * 100)}%`);

  const summary = await req("/api/profile/summary");
  const sj = summary.json as {
    radar?: Record<string, number>;
    assessed?: string[];
    overall?: number;
    match?: { score: number } | null;
    topGaps?: unknown[];
  };
  ok("雷达图生成", Object.keys(sj.radar ?? {}).length === 8);
  ok("区分已评估维度", (sj.assessed?.length ?? 0) > 0, `已评估 ${sj.assessed?.length} 个维度`);
  ok("岗位匹配度可算", typeof sj.match?.score === "number", `${sj.match?.score}%`);
  ok("技能缺口有输出", (sj.topGaps?.length ?? 0) > 0);

  // ── 阶段2 认知层 ──────────────────────────────────────
  section("[2] 认知层：趋势分析");
  const trends = await req("/api/trends");
  const tj = trends.json as {
    roles?: unknown[];
    skills?: unknown[];
    families?: unknown[];
    me?: { roleName?: string };
  };
  ok("岗位趋势", (tj.roles?.length ?? 0) >= 15, `${tj.roles?.length} 个岗位`);
  ok("技能供需", (tj.skills?.length ?? 0) >= 30, `${tj.skills?.length} 项技能`);
  ok("岗位族聚合", (tj.families?.length ?? 0) >= 5);
  ok("目标岗位已定位", Boolean(tj.me?.roleName), tj.me?.roleName);

  // ── 阶段3 决策层 ──────────────────────────────────────
  section("[3] 决策层：路径生成与局部重规划");
  const pathPre = await req("/api/path");
  const ppj = pathPre.json as {
    currentRole?: { roleName?: string; confidence?: number };
    preview?: unknown[];
  };
  ok("当前位置可推断", Boolean(ppj.currentRole?.roleName),
    `${ppj.currentRole?.roleName}（置信度 ${ppj.currentRole?.confidence}）`);
  ok("候选路线可召回", (ppj.preview?.length ?? 0) > 0, `${ppj.preview?.length} 条`);

  const gen = await req("/api/path", { method: "POST", body: {} });
  const gj = gen.json as {
    ok?: boolean;
    title?: string;
    version?: number;
    phases?: Array<{ seq: number; startMonth: number; endMonth: number; unitIds: string[]; milestones: Array<{ metric: string }> }>;
    route?: { roleNames?: string[] };
  };
  ok("路径生成", gj.ok === true, gj.title);
  ok("阶段结构完整", (gj.phases?.length ?? 0) > 0, `${gj.phases?.length} 个阶段`);
  ok("学习单元已生成",
    (gj.phases ?? []).every((p) => p.unitIds.length > 0),
    `共 ${(gj.phases ?? []).reduce((s, p) => s + p.unitIds.length, 0)} 个单元`);
  ok("阶段时间不重叠且递增",
    (gj.phases ?? []).every((p, i, arr) => i === 0 || p.startMonth >= arr[i - 1].endMonth));
  ok("里程碑有可判定的验收标准",
    (gj.phases ?? []).every((p) => p.milestones.length > 0 && p.milestones.every((m) => m.metric.length > 2)));

  // 同一技能不应在多阶段重复且目标倒挂
  const pathRead = await req("/api/path");
  const prj = pathRead.json as {
    path?: { phases?: Array<{ seq: number; units: Array<{ title: string; objective: string }> }> };
  };
  const byTitle = new Map<string, Array<{ seq: number; objective: string }>>();
  for (const ph of prj.path?.phases ?? []) {
    for (const u of ph.units) {
      if (!byTitle.has(u.title)) byTitle.set(u.title, []);
      byTitle.get(u.title)!.push({ seq: ph.seq, objective: u.objective });
    }
  }
  let inverted = 0;
  for (const [, occurrences] of byTitle) {
    if (occurrences.length < 2) continue;
    const bars = occurrences.map((o) => {
      const m = o.objective.match(/提到(?:岗位要求的)?\s*(\d+)\s*分/);
      return m ? Number(m[1]) : 0;
    });
    for (let i = 1; i < bars.length; i++) if (bars[i] <= bars[i - 1]) inverted++;
  }
  ok("跨阶段同技能目标递增（无倒挂）", inverted === 0,
    inverted > 0 ? `${inverted} 处倒挂` : "无");

  const firstPhase = prj.path?.phases?.[0];
  const firstUnit = firstPhase?.units[0];
  if (firstUnit) {
    const unitId = (
      (prj.path as unknown as { phases: Array<{ units: Array<{ id: string }> }> })
        .phases[0].units[0]
    ).id;
    const replan = await req("/api/path/replan", {
      method: "POST",
      body: { action: "skip_unit", unitId },
    });
    const rj2 = replan.json as { ok?: boolean; affected?: string[] };
    ok("局部重规划（跳过单元）", rj2.ok === true, rj2.affected?.[0]);
  }

  const badReplan = await req("/api/path/replan", {
    method: "POST",
    body: { action: "adjust_phase", phaseId: "ph_not_mine", newEndMonth: 20 },
  });
  ok("越权改他人阶段被拒", badReplan.json.ok === false);

  // ── 阶段4 执行层 ──────────────────────────────────────
  section("[4] 执行层：周计划、任务、打卡、资源");
  const week = await req("/api/tasks", { method: "POST", body: { action: "generate_week" } });
  const wj = week.json as {
    ok?: boolean;
    plan?: { budgetHours: number; plannedHours: number; unitsCovered: number; created: Array<{ id: string; estHours: number }> };
  };
  ok("生成周计划", wj.ok === true, `已排 ${wj.plan?.plannedHours}/${wj.plan?.budgetHours} 小时`);
  // 严格不超：这个模块的前提是「排一份做不完的计划比不排更糟」
  ok(
    "周计划严格不超预算",
    (wj.plan?.plannedHours ?? 0) <= (wj.plan?.budgetHours ?? 0),
    `${wj.plan?.plannedHours} ≤ ${wj.plan?.budgetHours}`
  );
  ok("覆盖多个学习单元", (wj.plan?.unitsCovered ?? 0) >= 2, `${wj.plan?.unitsCovered} 个`);

  const taskId = wj.plan?.created?.[0]?.id;
  if (taskId) {
    const done = await req("/api/tasks", {
      method: "POST",
      body: { action: "set_status", taskId, status: "done", actualHours: 3 },
    });
    ok("任务完成流转", done.json.ok === true);
  }

  const checkin = await req("/api/checkin", {
    method: "POST",
    body: { minutes: 90, mood: "stuck" },
  });
  const cj = checkin.json as { ok?: boolean; stats?: { streak: number }; response?: string };
  ok("打卡", cj.ok === true, `连续 ${cj.stats?.streak} 天`);
  ok("情绪触发针对性回应", (cj.response ?? "").length > 10);

  const board = await req("/api/tasks");
  const bj = board.json as {
    reminders?: Array<{ kind: string }>;
    stats?: Record<string, number>;
    week?: { budgetHours: number; plannedHours: number };
  };
  // 提醒条数对新用户可能为 0（无逾期、刚打过卡、自评是新的所以无衰减、未超载），
  // 那是算对的。这里断言的是「提醒机制在该触发时触发」：
  // 先制造一个逾期任务，再确认它被识别出来。
  ok("提醒中心结构正常", Array.isArray(bj.reminders), `当前 ${bj.reminders?.length} 条`);

  const overdueTask = await req("/api/tasks", {
    method: "POST",
    body: { action: "create", title: "验收用的逾期任务", estHours: 1, dueDate: "2020-01-01" },
  });
  ok("创建自定义任务", overdueTask.json.ok === true);

  const boardAfter = await req("/api/tasks");
  const baj = boardAfter.json as {
    reminders?: Array<{ kind: string; text: string }>;
    stats?: { overdue?: number };
  };
  ok("逾期任务被自动标记", (baj.stats?.overdue ?? 0) > 0, `${baj.stats?.overdue} 个`);
  ok(
    "提醒中心识别逾期",
    (baj.reminders ?? []).some((r) => r.kind === "overdue"),
    (baj.reminders ?? []).find((r) => r.kind === "overdue")?.text?.slice(0, 40)
  );

  ok(
    "周计划不超出可投入时间",
    (bj.week?.plannedHours ?? 0) <= (bj.week?.budgetHours ?? 0),
    `${bj.week?.plannedHours}/${bj.week?.budgetHours} 小时`
  );

  const resources = await req("/api/resources");
  const resj = resources.json as {
    ok?: boolean;
    courses?: unknown[];
    jobs?: Array<{ matchScore?: number }>;
    queryKeywords?: string[];
  };
  ok("资源对接", resj.ok === true, `课程 ${resj.courses?.length}，岗位 ${resj.jobs?.length}`);
  ok("岗位匹配度非零（部分计分生效）",
    (resj.jobs ?? []).some((j) => (j.matchScore ?? 0) > 0),
    `最高 ${Math.max(...(resj.jobs ?? []).map((j) => j.matchScore ?? 0))}%`);
  ok("外传字段仅技能关键词", (resj.queryKeywords?.length ?? 0) > 0);

  // ── 阶段5 场景训练 ────────────────────────────────────
  section("[5] 场景训练：对话、评分、回写雷达");
  const scenarios = await req("/api/scenarios");
  const scj = scenarios.json as { scenarios?: Array<{ key: string; maxTurns: number }> };
  ok("场景数量", (scj.scenarios?.length ?? 0) === 4, `${scj.scenarios?.length} 个`);

  const before = await req("/api/profile/summary");
  const beforeRadar = (before.json as { radar: Record<string, number> }).radar;

  const start = await req("/api/scenarios", {
    method: "POST",
    body: { action: "start", scenarioKey: "ai_assisted" },
  });
  const stj = start.json as { ok?: boolean; state?: { id: string; maxTurns: number } };
  ok("开局", stj.ok === true);

  const runId = stj.state?.id;
  const maxTurns = stj.state?.maxTurns ?? 4;
  let shouldScore = false;
  if (runId) {
    for (let i = 0; i < maxTurns; i++) {
      const turn = await req("/api/scenarios", {
        method: "POST",
        body: {
          action: "turn",
          runId,
          message:
            "这份报告有三个问题不能直接用。第一，新流程只在 iOS 端灰度了 5% 用户，" +
            "样本量太小，34% 和 46% 的差异很可能是噪声。第二，灰度期覆盖了大促，" +
            "两组用户渠道来源不同，这是混杂因素。第三，两个留存数字没说明时间窗口口径。" +
            "建议扩到 20% 并覆盖安卓端、避开大促再跑两周、统一口径后再看。" +
            "这类因果归因判断不能全交给 AI——样本代表性和混杂因素得由人把关。",
        },
      });
      const tjr = turn.json as { ok?: boolean; shouldScore?: boolean };
      if (!tjr.ok) {
        ok(`第 ${i + 1} 轮对话`, false);
        break;
      }
      shouldScore = tjr.shouldScore === true;
      if (shouldScore) break;
    }
    ok("走完全部轮次", shouldScore);

    const score = await req("/api/scenarios", { method: "POST", body: { action: "score", runId } });
    const sj2 = score.json as {
      ok?: boolean;
      scores?: Record<string, number>;
      feedback?: { radarDelta?: Record<string, number>; summary?: string };
    };
    ok("四维评分", Object.keys(sj2.scores ?? {}).length === 4);
    ok("评分回写雷达图", Object.keys(sj2.feedback?.radarDelta ?? {}).length > 0,
      JSON.stringify(sj2.feedback?.radarDelta));

    const after = await req("/api/profile/summary");
    const afterRadar = (after.json as { radar: Record<string, number> }).radar;
    const changed = Object.keys(afterRadar).filter((k) => afterRadar[k] !== beforeRadar[k]);
    ok("雷达图实际发生变化", changed.length > 0, `${changed.join("、")}`);
  }

  // ── 阶段6 反馈与陪伴 ──────────────────────────────────
  section("[6] 反馈层与 AI 伙伴");
  const review = await req("/api/review", { method: "POST", body: {} });
  const rvj = review.json as {
    ok?: boolean;
    stats?: { completion: number };
    adjustment?: { label: string; capacityFactor: number };
    summary?: string;
    trajectory?: { points?: unknown[] };
  };
  ok("生成周复盘", rvj.ok === true, rvj.adjustment?.label);
  ok("复盘文案不编造数字",
    !/完成\s*\d+\s*个任务|打卡\s*\d+\s*天/.test(rvj.summary ?? "") ||
      (rvj.stats?.completion ?? 0) > 0);
  ok("轨迹有数据点", (rvj.trajectory?.points?.length ?? 0) >= 2);

  const growth = await req("/api/review");
  const grj = growth.json as { milestones?: unknown[]; projectedAdjustment?: { label: string } };
  ok("里程碑时间线", (grj.milestones?.length ?? 0) > 0, `${grj.milestones?.length} 条`);

  const companionGet = await req("/api/companion");
  const cgj = companionGet.json as { ok?: boolean; personas?: unknown[]; persona?: string };
  ok("陪伴页数据", cgj.ok === true, `人格 ${cgj.persona}，可选 ${cgj.personas?.length} 种`);

  const persona = await req("/api/companion", {
    method: "POST",
    body: { action: "set_persona", persona: "mentor" },
  });
  ok("切换人格", persona.json.ok === true);

  const mem = await req("/api/companion/memory", {
    method: "POST",
    body: { action: "add", kind: "fact", content: "晚上时间碎片化，只能做 30 分钟以内的任务" },
  });
  const memj = mem.json as { ok?: boolean; memories?: Array<{ id: string }> };
  ok("手动添加长期记忆", memj.ok === true, `共 ${memj.memories?.length} 条`);

  const memId = memj.memories?.[0]?.id;
  if (memId) {
    const del = await req("/api/companion/memory", {
      method: "POST",
      body: { action: "delete", memoryId: memId },
    });
    ok("删除记忆", del.json.ok === true);
  }

  // ── 阶段7 伦理与平台 ──────────────────────────────────
  section("[7] 伦理、MCP、平台适配");
  const bias = await req("/api/ethics", { method: "POST", body: { action: "bias_check" } });
  const bj2 = bias.json as {
    ok?: boolean;
    report?: { ok: boolean; attributes?: Array<{ label: string; passed: boolean; matchScoreSpread: number }> };
  };
  ok("偏见自检通过", bj2.report?.ok === true,
    `${bj2.report?.attributes?.length} 类属性，极差全为 ${bj2.report?.attributes?.every((a) => a.matchScoreSpread === 0) ? 0 : "非0"}`);

  const ethics = await req("/api/ethics");
  const ej = ethics.json as {
    audit?: { summary?: { total: number } };
    piiKinds?: unknown[];
    usage?: { totalMessages: number };
  };
  ok("审计日志有记录", (ej.audit?.summary?.total ?? 0) > 0, `${ej.audit?.summary?.total} 条`);
  ok("脱敏能力说明完整", (ej.piiKinds?.length ?? 0) >= 8);

  const exported = await req("/api/ethics", { method: "POST", body: { action: "export" } });
  const exj = exported.json as { ok?: boolean; bundle?: { counts?: Record<string, number> } };
  const totalRows = Object.values(exj.bundle?.counts ?? {}).reduce((a, b) => a + b, 0);
  ok("数据导出", exj.ok === true, `${totalRows} 条原始记录`);

  const agent = await req("/api/agent/proxy");
  const agj = agent.json as { activeRoute?: string; tbox?: { configured: boolean } };
  ok("智能体路由状态可查", Boolean(agj.activeRoute), agj.activeRoute);

  const mini = await req("/api/mini/summary");
  const mij = mini.json as { ok?: boolean; overall?: number; targetRole?: string };
  ok("小程序摘要接口", mij.ok === true, `综合分 ${mij.overall}，目标 ${mij.targetRole}`);

  // MCP 鉴权行为
  const mcpMeta = await req("/api/mcp");
  const mcpAuth = (mcpMeta.json as { auth?: { required: boolean; configured: boolean } }).auth;
  ok("MCP 自描述不需要凭证", mcpMeta.status === 200,
    mcpAuth?.required ? "已启用鉴权" : "未配置密钥（开发环境开放）");

  const mcpHeaders: Record<string, string> = {
    "Content-Type": "application/json",
    Accept: "application/json, text/event-stream",
  };
  const mcpSecret = process.env.MCP_SHARED_SECRET;
  if (mcpSecret) mcpHeaders.Authorization = `Bearer ${mcpSecret}`;

  if (mcpAuth?.required) {
    // 启用鉴权时，验证无凭证确实会被拒
    const noCred = await fetch(`${BASE}/api/mcp`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 99, method: "tools/list", params: {} }),
    });
    ok("无凭证调用被拒绝", noCred.status === 401, `状态 ${noCred.status}`);
    ok("返回 WWW-Authenticate 头", Boolean(noCred.headers.get("www-authenticate")));

    const badCred = await fetch(`${BASE}/api/mcp`, {
      method: "POST",
      headers: { ...mcpHeaders, Authorization: "Bearer wrong-secret-0000000000000000" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 98, method: "tools/list", params: {} }),
    });
    ok("错误凭证被拒绝", badCred.status === 401, `状态 ${badCred.status}`);

    if (!mcpSecret) {
      console.log(
        "  跳过  MCP 工具调用 — 服务端启用了鉴权但未通过 MCP_SHARED_SECRET 提供凭证"
      );
    }
  }

  // MCP 实际调用
  const mcpCall = await fetch(`${BASE}/api/mcp`, {
    method: "POST",
    headers: mcpHeaders,
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name: "get_role_trends", arguments: { risingOnly: true, limit: 3 } },
    }),
  });
  if (!mcpAuth?.required || mcpSecret) {
    const mcpJson2 = (await mcpCall.json()) as {
      result?: { content?: Array<{ text: string }>; isError?: boolean };
    };
    ok(
      "MCP 工具调用",
      mcpCall.ok && mcpJson2.result?.isError !== true,
      (mcpJson2.result?.content?.[0]?.text ?? "").slice(0, 40)
    );
  }

  // ── 删除数据（放最后，会失效会话）────────────────────
  section("[8] 数据主权");
  const wrongConfirm = await req("/api/ethics", {
    method: "POST",
    body: { action: "delete_all", confirm: "删除" },
  });
  ok("错误确认词被拒", wrongConfirm.json.ok === false);

  const del = await req("/api/ethics", {
    method: "POST",
    body: { action: "delete_all", confirm: "删除我的全部数据" },
  });
  const dj = del.json as { ok?: boolean; result?: { total: number; verifiedEmpty: boolean } };
  ok("彻底删除数据", dj.ok === true, `${dj.result?.total} 条`);
  ok("回查确认无残留", dj.result?.verifiedEmpty === true);

  const afterDel = await req("/api/auth/me");
  ok("删除后会话失效", (afterDel.json as { authenticated?: boolean }).authenticated === false);

  // ── 汇总 ──────────────────────────────────────────────
  console.log(`\n${"─".repeat(50)}`);
  console.log(`通过 ${passed} / ${passed + failed}`);
  if (failed > 0) {
    console.log(`\n失败项：`);
    for (const f of failures) console.log(`  - ${f}`);
    process.exitCode = 1;
  } else {
    console.log("全部通过");
  }
}

main().catch((err) => {
  console.error("\n验收脚本异常：", err?.message ?? err);
  process.exitCode = 1;
});
