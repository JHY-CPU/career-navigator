/**
 * 本文件由 mini-programs/sync-shared.js 自动生成，请勿直接修改。
 * 源文件：mini-programs/shared/radar.js
 * 改完源文件后运行：node mini-programs/sync-shared.js
 */
/**
 * 八维雷达图：canvas 2D 手绘
 *
 * 为什么不用图表库：小程序里引 ECharts 要 10 万行以上的包体，
 * 而这里只需要画一个固定形状的八边形。手绘 200 行，
 * 包体几乎不增加，也不用处理库的小程序适配问题。
 *
 * 两端共用：支付宝和微信的 canvas 2D 接口在绘图 API 上一致
 * （都是标准 CanvasRenderingContext2D），差异只在获取 context 的方式，
 * 那部分留给各端的页面处理。
 *
 * 这个文件是纯函数 + 绘图，不碰任何平台 API，所以能直接共用。
 */

/** 与 Web 端 src/lib/domain/dimensions.ts 保持一致 */
var DIMENSIONS = [
  { key: "hard_skill", short: "硬技能", color: "#2dd4bf" },
  { key: "ai_collab", short: "AI 协作", color: "#a78bfa" },
  { key: "data_literacy", short: "数据素养", color: "#60a5fa" },
  { key: "communication", short: "沟通协作", color: "#34d399" },
  { key: "delivery", short: "项目交付", color: "#fbbf24" },
  { key: "learning", short: "学习迁移", color: "#f472b6" },
  { key: "influence", short: "影响力", color: "#fb923c" },
  { key: "irreplaceability", short: "不可替代", color: "#f87171" },
];

var COLORS = {
  grid: "#26324f",
  axis: "#26324f",
  label: "#a5b1c9",
  labelDim: "#6b7896",
  current: "#2dd4bf",
  benchmark: "#fbbf24",
};

/**
 * @param ctx canvas 2D context
 * @param opts {
 *   width, height, dpr,
 *   radar: { [key]: 0-100 },
 *   benchmark: { [key]: 0-100 } | null,
 *   assessed: [key]      未在此列表中的维度标为未评估
 * }
 */
function drawRadar(ctx, opts) {
  var w = opts.width;
  var h = opts.height;
  var radar = opts.radar || {};
  var benchmark = opts.benchmark || null;
  var assessed = opts.assessed || [];

  var cx = w / 2;
  var cy = h / 2 + 4;
  // 留出标签空间：标签在最外圈之外，取较小边的 32% 作为半径
  var R = Math.min(w, h) * 0.32;
  var n = DIMENSIONS.length;

  ctx.clearRect(0, 0, w, h);

  // 顶点角度：从正上方开始顺时针
  function angleAt(i) {
    return -Math.PI / 2 + (i * 2 * Math.PI) / n;
  }
  function pointAt(i, ratio) {
    var a = angleAt(i);
    return { x: cx + Math.cos(a) * R * ratio, y: cy + Math.sin(a) * R * ratio };
  }

  // ── 同心网格 ────────────────────────────────────────────
  var rings = [0.25, 0.5, 0.75, 1];
  for (var r = 0; r < rings.length; r++) {
    ctx.beginPath();
    for (var i = 0; i < n; i++) {
      var p = pointAt(i, rings[r]);
      if (i === 0) ctx.moveTo(p.x, p.y);
      else ctx.lineTo(p.x, p.y);
    }
    ctx.closePath();
    ctx.strokeStyle = COLORS.grid;
    ctx.lineWidth = r === rings.length - 1 ? 1.2 : 0.6;
    ctx.stroke();
  }

  // ── 轴线 ────────────────────────────────────────────────
  for (var j = 0; j < n; j++) {
    var pe = pointAt(j, 1);
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(pe.x, pe.y);
    ctx.strokeStyle = COLORS.axis;
    ctx.lineWidth = 0.6;
    ctx.stroke();
  }

  // ── 数据多边形 ──────────────────────────────────────────
  function drawSeries(data, color, dashed, fill) {
    ctx.beginPath();
    for (var i = 0; i < n; i++) {
      var v = Math.max(0, Math.min(100, Number(data[DIMENSIONS[i].key]) || 0));
      var p = pointAt(i, v / 100);
      if (i === 0) ctx.moveTo(p.x, p.y);
      else ctx.lineTo(p.x, p.y);
    }
    ctx.closePath();

    if (fill) {
      ctx.fillStyle = hexToRgba(color, 0.18);
      ctx.fill();
    }
    if (dashed && ctx.setLineDash) ctx.setLineDash([4, 3]);
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.8;
    ctx.stroke();
    if (dashed && ctx.setLineDash) ctx.setLineDash([]);
  }

  // 基准先画，当前能力压在上面
  if (benchmark) drawSeries(benchmark, COLORS.benchmark, true, false);
  drawSeries(radar, COLORS.current, false, true);

  // ── 顶点圆点 ────────────────────────────────────────────
  for (var k = 0; k < n; k++) {
    var dim = DIMENSIONS[k];
    var val = Math.max(0, Math.min(100, Number(radar[dim.key]) || 0));
    var pt = pointAt(k, val / 100);
    var isAssessed = assessed.length === 0 || assessed.indexOf(dim.key) >= 0;

    ctx.beginPath();
    ctx.arc(pt.x, pt.y, isAssessed ? 3 : 2.2, 0, Math.PI * 2);
    ctx.fillStyle = isAssessed ? dim.color : COLORS.labelDim;
    ctx.fill();
  }

  // ── 标签与分数 ──────────────────────────────────────────
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (var m = 0; m < n; m++) {
    var d = DIMENSIONS[m];
    var score = Math.round(Math.max(0, Math.min(100, Number(radar[d.key]) || 0)));
    var notAssessed = assessed.length > 0 && assessed.indexOf(d.key) < 0;
    var lp = pointAt(m, 1.3);

    // 靠左右两侧的标签调整对齐，避免超出画布
    if (lp.x < cx - R * 0.3) ctx.textAlign = "right";
    else if (lp.x > cx + R * 0.3) ctx.textAlign = "left";
    else ctx.textAlign = "center";

    ctx.fillStyle = notAssessed ? COLORS.labelDim : COLORS.label;
    ctx.font = "10px sans-serif";
    ctx.fillText(d.short, lp.x, lp.y - 6);

    ctx.fillStyle = notAssessed ? COLORS.labelDim : d.color;
    ctx.font = "11px sans-serif";
    ctx.fillText(notAssessed ? "未评估" : String(score), lp.x, lp.y + 7);
  }
}

function hexToRgba(hex, alpha) {
  var h = hex.replace("#", "");
  if (h.length === 3) {
    h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
  }
  var r = parseInt(h.slice(0, 2), 16);
  var g = parseInt(h.slice(2, 4), 16);
  var b = parseInt(h.slice(4, 6), 16);
  return "rgba(" + r + "," + g + "," + b + "," + alpha + ")";
}

/** 把接口返回的雷达数据整理成列表，供列表视图展示 */
function toRadarList(radar, benchmark, assessed) {
  var out = [];
  for (var i = 0; i < DIMENSIONS.length; i++) {
    var d = DIMENSIONS[i];
    var score = Math.round(Number((radar || {})[d.key]) || 0);
    var bar = benchmark ? Math.round(Number(benchmark[d.key]) || 0) : null;
    var isAssessed = !assessed || assessed.length === 0 || assessed.indexOf(d.key) >= 0;
    out.push({
      key: d.key,
      short: d.short,
      color: d.color,
      score: score,
      bar: bar,
      assessed: isAssessed,
      // 差距为正表示还没达到岗位要求
      gap: bar === null ? null : Math.max(0, bar - score),
      scoreText: isAssessed ? String(score) : "未评估",
    });
  }
  return out;
}

module.exports = {
  DIMENSIONS: DIMENSIONS,
  drawRadar: drawRadar,
  toRadarList: toRadarList,
};
