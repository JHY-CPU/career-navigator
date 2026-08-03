var app = getApp();
var radarLib = require("../../utils/radar");

Page({
  data: {
    loading: true,
    errorText: "",
    overall: 0,
    matchText: "—",
    assessedCount: 0,
    targetRole: "",
    hasBenchmark: false,
    dims: [],
    topGaps: [],
  },

  onLoad: function () {
    this.load();
  },

  onShow: function () {
    if (!this.data.loading) this.load();
  },

  load: function () {
    var self = this;
    self.setData({ loading: true, errorText: "" });

    wx.request({
      url: app.globalData.webBaseUrl + "/api/mini/summary",
      method: "GET",
      timeout: 10000,
      success: function (res) {
        var d = res.data || {};
        if (!d.ok) {
          self.setData({ loading: false, errorText: d.error || "读取失败" });
          return;
        }

        self.setData({
          loading: false,
          overall: d.overall || 0,
          matchText: d.matchScore === null ? "—" : d.matchScore + "%",
          assessedCount: d.assessedCount || 0,
          targetRole: d.targetRole || "目标岗位",
          hasBenchmark: !!d.benchmark,
          dims: radarLib.toRadarList(d.radar, d.benchmark, d.assessed),
          topGaps: d.topGaps || [],
        });

        self._pending = {
          radar: d.radar || {},
          benchmark: d.benchmark || null,
          assessed: d.assessed || [],
        };
        // setData 后 canvas 才会被渲染出来，查询要放在回调里
        self.setData({}, function () {
          self.queryCanvas();
        });
      },
      fail: function (err) {
        console.error("请求失败", err);
        self.setData({ loading: false, errorText: "无法连接 Web 服务" });
      },
    });
  },

  /**
   * 微信取 canvas 2D 节点必须用 fields({ node: true, size: true })
   *
   * 与支付宝的差异只在这一步；拿到 context 之后的绘图代码两端共用。
   */
  queryCanvas: function () {
    var self = this;
    wx.createSelectorQuery()
      .select("#radarCanvas")
      .fields({ node: true, size: true })
      .exec(function (res) {
        var item = res && res[0];
        if (!item || !item.node) return;
        self._canvasNode = item.node;
        self._canvasSize = { width: item.width, height: item.height };
        self.tryDraw();
      });
  },

  onCanvasReady: function () {
    // 微信不一定触发该事件，保留作为兜底入口
    this.queryCanvas();
  },

  tryDraw: function () {
    if (!this._canvasNode || !this._pending) return;

    var node = this._canvasNode;
    var ctx = node.getContext("2d");
    var dpr = (wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync())
      .pixelRatio || 2;

    // 用查询到的实际布局尺寸，比按屏幕宽度推算更准
    var size = this._canvasSize || {};
    var cssW = size.width || 300;
    var cssH = size.height || Math.min(cssW, 320);

    node.width = cssW * dpr;
    node.height = cssH * dpr;
    ctx.scale(dpr, dpr);

    radarLib.drawRadar(ctx, {
      width: cssW,
      height: cssH,
      radar: this._pending.radar,
      benchmark: this._pending.benchmark,
      assessed: this._pending.assessed,
    });
  },

  openPath: function () {
    wx.navigateTo({
      url:
        "/pages/webview/webview?url=" +
        encodeURIComponent(app.globalData.webBaseUrl + app.globalData.routes.path),
    });
  },
});
