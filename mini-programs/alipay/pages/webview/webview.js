Page({
  data: { url: "" },

  onLoad(query) {
    const url = decodeURIComponent(query.url || "");
    this.setData({ url });
    // 标题由页面路径推断，比停在「加载中」体验好
    const label = url.split("/").pop() || "";
    my.setNavigationBar({ title: label ? `AI 职业导航 · ${label}` : "AI 职业导航" });
  },

  onMessage(e) {
    // 预留：Web 端可通过 postMessage 通知小程序（如触发原生分享）
    console.log("来自 web-view 的消息", e.detail);
  },
});
