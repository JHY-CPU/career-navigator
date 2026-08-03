Page({
  data: { url: "" },

  onLoad(query) {
    const url = decodeURIComponent(query.url || "");
    this.setData({ url });
    const label = url.split("/").pop() || "";
    wx.setNavigationBarTitle({
      title: label ? `AI 职业导航 · ${label}` : "AI 职业导航",
    });
  },

  onMessage(e) {
    console.log("来自 web-view 的消息", e.detail);
  },
});
