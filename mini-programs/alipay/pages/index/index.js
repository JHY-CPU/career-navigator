const app = getApp();

/** 六大闭环角标与 Web 端保持一致 */
const ENTRIES = [
  { icon: "🧭", label: "成长面板", route: "dashboard", loop: "感知" },
  { icon: "👤", label: "职业画像", route: "profile", loop: "感知" },
  { icon: "📈", label: "趋势洞察", route: "trends", loop: "认知" },
  { icon: "🗺️", label: "职业路径", route: "path", loop: "决策" },
  { icon: "✅", label: "任务看板", route: "tasks", loop: "执行" },
  { icon: "🎭", label: "场景训练", route: "scenarios", loop: "生成" },
  { icon: "🌱", label: "成长轨迹", route: "growth", loop: "反馈" },
  { icon: "💬", label: "AI 伙伴", route: "companion", loop: "反馈" },
  { icon: "🔒", label: "隐私与伦理", route: "ethics", loop: "全流程" },
];

Page({
  data: {
    entries: ENTRIES,
    loaded: false,
    errorText: "",
    summary: { overall: 0, matchScore: 0, streak: 0, targetRole: "" },
  },

  onLoad() {
    this.loadSummary();
  },

  onShow() {
    // 从 webview 返回时刷新，让打卡等操作的结果立刻反映在首页
    if (this.data.loaded) this.loadSummary();
  },

  loadSummary() {
    const base = app.globalData.webBaseUrl;

    // 小程序端只读摘要，不做写操作——写操作都在 webview 里完成，
    // 避免两端各写一套逻辑后出现不一致
    my.request({
      url: `${base}/api/mini/summary`,
      method: "GET",
      timeout: 10000,
      success: (res) => {
        const d = res.data || {};
        if (!d.ok) {
          this.setData({
            errorText: d.error || "未登录，请先在 Web 端登录",
            loaded: false,
          });
          return;
        }
        this.setData({
          loaded: true,
          errorText: "",
          summary: {
            overall: d.overall || 0,
            matchScore: d.matchScore === null ? "—" : d.matchScore,
            streak: d.streak || 0,
            targetRole: d.targetRole || "",
          },
        });
      },
      fail: (err) => {
        this.setData({
          loaded: false,
          errorText: "无法连接 Web 服务",
        });
        console.error("请求失败", err);
      },
    });
  },

  openWeb(e) {
    const route = e.currentTarget.dataset.route;
    const path = app.globalData.routes[route] || "/dashboard";
    my.navigateTo({
      url: `/pages/webview/webview?url=${encodeURIComponent(
        app.globalData.webBaseUrl + path
      )}`,
    });
  },
});
