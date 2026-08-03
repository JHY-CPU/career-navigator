/**
 * 无障碍包装的真实产出标记
 *
 * chart-a11y.test.ts 验证的是概括文字的内容，这里验证的是 DOM 结构：
 * role、aria 关联、表格语义、以及「隐藏但读屏可达」这个关键点。
 *
 * 为什么不用 curl 抓页面验证：核心页面都是客户端渲染，
 * 首屏 HTML 只有加载态，图表根本不在里面。直接渲染组件更直接可靠。
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { ChartA11y } from "../src/components/charts/a11y";

/** 图形本体用占位元素代替：ECharts 需要 DOM，这里只测包装层 */
const markup = (defaultOpen = false) =>
  renderToStaticMarkup(
    <ChartA11y
      summary="八维能力雷达图。当前能力平均 50 分，最高是专业硬技能 80 分。"
      caption="八个能力维度的分数明细（满分 100）。"
      columns={[
        { key: "current", label: "当前能力" },
        { key: "target", label: "岗位要求" },
      ]}
      rows={[
        { label: "专业硬技能", cells: { current: 80, target: 70 } },
        { label: "AI 协作力", cells: { current: 20, target: 80 } },
      ]}
      defaultOpen={defaultOpen}
    >
      <div data-testid="chart-body">图形占位</div>
    </ChartA11y>
  );

describe("图表无障碍包装的产出标记", () => {
  test("图形部分对读屏软件呈现为带说明的图片", () => {
    const html = markup();
    assert.match(html, /role="img"/);
    assert.match(html, /aria-label="八维能力雷达图/);
  });

  test("SVG 本体被 aria-hidden 屏蔽，避免念出大量路径节点", () => {
    const html = markup();
    assert.match(html, /aria-hidden="true"/);
    // 占位内容应在被屏蔽的容器里
    const hiddenIdx = html.indexOf('aria-hidden="true"');
    const bodyIdx = html.indexOf("chart-body");
    assert.ok(hiddenIdx >= 0 && bodyIdx > hiddenIdx, "图形应位于 aria-hidden 容器内");
  });

  test("aria-describedby 指向数据表，且 id 真实存在", () => {
    const html = markup();
    const m = html.match(/aria-describedby="([^"]+)"/);
    assert.ok(m, "应有 aria-describedby");
    const id = m![1];
    assert.ok(
      html.includes(`id="${id}"`),
      `aria-describedby 指向的 id="${id}" 必须在文档中存在，否则关联无效`
    );
  });

  test("折叠时用 sr-only 而非 hidden，读屏软件仍能读到", () => {
    const html = markup(false);
    assert.match(html, /class="[^"]*sr-only/);
    // hidden 属性会让读屏软件也读不到，那这个表就白做了
    assert.doesNotMatch(html, /<div[^>]*\shidden(\s|>)/);
  });

  test("展开时移除 sr-only，视觉用户也能看到表格", () => {
    const html = markup(true);
    const tableWrap = html.match(/<div id="[^"]+" class="([^"]*)"/);
    assert.ok(tableWrap, "应能取到表格容器的 class");
    assert.ok(
      !tableWrap![1].includes("sr-only"),
      `展开时不应带 sr-only，实际：${tableWrap![1]}`
    );
  });

  test("表格语义完整：caption、列头、行头", () => {
    const html = markup();
    assert.match(html, /<caption/);
    assert.match(html, /scope="col"/);
    assert.match(html, /scope="row"/);
    // 行头用 th 而非 td，屏幕阅读器才能在导航时播报所在行
    assert.match(html, /<th scope="row"/);
  });

  test("数据值真实出现在表格里", () => {
    const html = markup();
    for (const v of ["专业硬技能", "AI 协作力", "80", "70", "20"]) {
      assert.ok(html.includes(v), `表格应包含「${v}」`);
    }
  });

  test("展开按钮有 aria-expanded 与 aria-controls，且指向同一个表", () => {
    const html = markup();
    assert.match(html, /aria-expanded="false"/);
    const controls = html.match(/aria-controls="([^"]+)"/);
    const describes = html.match(/aria-describedby="([^"]+)"/);
    assert.ok(controls && describes);
    assert.equal(
      controls![1],
      describes![1],
      "aria-controls 与 aria-describedby 应指向同一个数据表"
    );
  });

  test("展开状态反映在 aria-expanded 上", () => {
    assert.match(markup(true), /aria-expanded="true"/);
  });

  test("按钮有可见的键盘焦点样式", () => {
    // 只用 hover 不给 focus-visible 的话，键盘用户看不出焦点在哪
    assert.match(markup(), /focus-visible:outline/);
  });

  test("行数提示与实际行数一致", () => {
    assert.match(markup(), /2 行数据/);
  });
});
