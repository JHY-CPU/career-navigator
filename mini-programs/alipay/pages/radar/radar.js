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
    // 从 webview 改完画像返回时刷新
    if (!this.data.loading) this.load();
  },

  load: function () {
    var self = this;
    self.setData({ loading: true, errorText: "" });

    my.request({
      url: app.globalData.webBaseUrl + "/api/mini/summary",
      method: "GET",
      timeout: 10000,
      success: function (res) {
        var d = res.data || {};
        if (!d.ok) {
          self.setData({
            loading: false,
            errorText: d.error || "读取失败",
          });
          return;
        }

        var dims = radarLib.toRadarList(d.radar, d.benchmark, d.assessed);
        self.setData({
          loading: false,
          overall: d.overall || 0,
          matchText: d.matchScore === null ? "—" : d.matchScore + "%",
          assessedCount: d.assessedCount || 0,
          targetRole: d.targetRole || "目标岗位",
          hasBenchmark: !!d.benchmark,
          dims: dims,
          topGaps: d.topGaps || [],
        });

        self._pending = {
          radar: d.radar || {},
          benchmark: d.benchmark || null,
          assessed: d.assessed || [],
        };
        // canvas 可能已经 ready，也可能还没；两条路径都要能画上
        self.tryDraw();
      },
      fail: function (err) {
        console.error("请求失败", err);
        self.setData({ loading: false, errorText: "无法连接 Web 服务" });
      },
    });
  },

  onCanvasReady: function () {
    var self = this;
    // 支付宝的 canvas 2D 需要通过 createSelectorQuery 拿节点
    my.createSelectorQuery()
      .select("#radarCanvas")
      .node()
      .exec(function (res) {
        var node = res && res[0] && res[0].node;
        if (!node) return;
        self._canvasNode = node;
        self.tryDraw();
      });
  },

  /**
   * 数据与 canvas 都就绪才画
   *
   * onCanvasReady 和 request 回调的先后顺序不确定，
   * 谁后到谁触发绘制，避免出现空白图。
   */
  tryDraw: function () {
    if (!this._canvasNode || !this._pending) return;

    var node = this._canvasNode;
    var ctx = node.getContext("2d");
    var info = my.getSystemInfoSync();
    var dpr = info.pixelRatio || 2;

    // CSS 尺寸取屏幕宽度减去左右边距，高度按 1:1 略压
    var cssW = info.windowWidth - 64;
    var cssH = Math.min(cssW, 320);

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
    my.navigateTo({
      url:
        "/pages/webview/webview?url=" +
        encodeURIComponent(app.globalData.webBaseUrl + app.globalData.routes.path),
    });
  },
});
