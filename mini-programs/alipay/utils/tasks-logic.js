/**
 * 本文件由 mini-programs/sync-shared.js 自动生成，请勿直接修改。
 * 源文件：mini-programs/shared/tasks-logic.js
 * 改完源文件后运行：node mini-programs/sync-shared.js
 */
/**
 * 任务页的纯逻辑，两端共用
 *
 * 只放不碰平台 API 的部分：热力条样式计算、请求体构造、
 * 数据整形。真正的 my.request / wx.request 留在各端页面里。
 *
 * 这样拆的收益：两端的 tasks.js 只剩薄薄一层平台适配，
 * 逻辑改一次两端生效，不会出现「支付宝端修了微信端没修」。
 */

var MOODS = [
  { key: "great", label: "状态很好", emoji: "🚀" },
  { key: "ok", label: "还行", emoji: "🙂" },
  { key: "tired", label: "有点累", emoji: "😮‍💨" },
  { key: "stuck", label: "卡住了", emoji: "😣" },
  { key: "anxious", label: "有点焦虑", emoji: "😰" },
];

/** 打卡时长的快捷选项。手机上让用户敲数字键盘不如直接点 */
var MINUTE_OPTIONS = [15, 30, 45, 60, 90, 120];

/**
 * 最近 14 天热力条
 *
 * 服务端只给有打卡记录的日期，没打卡的日子要在这里补空格，
 * 否则热力条会错位——比如中间断了 3 天，视觉上看不出来。
 */
function buildHeat(recent, todayStr) {
  var byDate = {};
  for (var i = 0; i < (recent || []).length; i++) {
    byDate[recent[i].date] = recent[i].minutes;
  }

  var today = parseDate(todayStr);
  var cells = [];
  for (var back = 13; back >= 0; back--) {
    var d = new Date(today.getTime());
    d.setDate(d.getDate() - back);
    var key = formatDate(d);
    var minutes = byDate[key] || 0;

    var style;
    if (minutes <= 0) {
      style = "background:#1a2540";
    } else {
      // 120 分钟为满亮度，25% 起步保证少量投入也看得见
      var ratio = Math.min(1, minutes / 120);
      var alpha = 0.25 + ratio * 0.75;
      style = "background:rgba(45,212,191," + alpha.toFixed(2) + ")";
    }
    cells.push({ date: key, minutes: minutes, style: style });
  }
  return cells;
}

/** 按本地日期分量格式化，不能用 toISOString（会按 UTC 退回前一天） */
function formatDate(d) {
  var m = String(d.getMonth() + 1);
  var day = String(d.getDate());
  if (m.length < 2) m = "0" + m;
  if (day.length < 2) day = "0" + day;
  return d.getFullYear() + "-" + m + "-" + day;
}

/** 从 YYYY-MM-DD 构造本地时间的 Date，避免被当成 UTC 解析 */
function parseDate(s) {
  if (!s) return new Date();
  var parts = String(s).split("-");
  if (parts.length !== 3) return new Date();
  return new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
}

/** 待办排序：过期最前，然后今天到期，再按截止日期 */
function sortTasks(tasks) {
  return (tasks || []).slice().sort(function (a, b) {
    var rank = function (t) {
      if (t.isOverdue) return 0;
      if (t.isToday) return 1;
      if (t.status === "doing") return 2;
      return 3;
    };
    var ra = rank(a);
    var rb = rank(b);
    if (ra !== rb) return ra - rb;
    if (a.dueDate && b.dueDate) return a.dueDate < b.dueDate ? -1 : 1;
    if (a.dueDate) return -1;
    if (b.dueDate) return 1;
    return 0;
  });
}

/** 整理接口返回，给页面 setData 用 */
function shapeTasksData(d) {
  return {
    tasks: sortTasks(d.tasks),
    doneThisWeek: d.doneThisWeek || [],
    stats: d.stats || { todo: 0, doing: 0, done: 0, overdue: 0 },
    week: d.week || { budgetHours: 0, plannedHours: 0, doneHours: 0 },
    checkin: d.checkin || { streak: 0, checkedToday: false, recent: [] },
    heat: buildHeat((d.checkin || {}).recent, d.today),
  };
}

module.exports = {
  MOODS: MOODS,
  MINUTE_OPTIONS: MINUTE_OPTIONS,
  buildHeat: buildHeat,
  formatDate: formatDate,
  parseDate: parseDate,
  sortTasks: sortTasks,
  shapeTasksData: shapeTasksData,
};
