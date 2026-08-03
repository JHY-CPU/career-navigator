var app = getApp();
var logic = require("../../utils/tasks-logic");

Page({
  data: {
    loading: true,
    errorText: "",
    seg: "active",
    tasks: [],
    doneThisWeek: [],
    stats: {},
    week: {},
    checkin: {},
    heat: [],
    moods: logic.MOODS,
    minuteOptions: logic.MINUTE_OPTIONS,
    minutes: 60,
    mood: "",
    checkinMsg: "",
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

    my.request({
      url: app.globalData.webBaseUrl + "/api/mini/tasks",
      method: "GET",
      timeout: 10000,
      success: function (res) {
        var d = res.data || {};
        if (!d.ok) {
          self.setData({ loading: false, errorText: d.error || "读取失败" });
          return;
        }
        var shaped = logic.shapeTasksData(d);
        shaped.loading = false;
        self.setData(shaped);
      },
      fail: function (err) {
        console.error("请求失败", err);
        self.setData({ loading: false, errorText: "无法连接 Web 服务" });
      },
    });
  },

  switchSeg: function (e) {
    this.setData({ seg: e.currentTarget.dataset.s });
  },

  pickMinutes: function (e) {
    this.setData({ minutes: Number(e.currentTarget.dataset.v) });
  },

  pickMood: function (e) {
    this.setData({ mood: e.currentTarget.dataset.k });
  },

  post: function (body, onOk) {
    var self = this;
    my.request({
      url: app.globalData.webBaseUrl + "/api/mini/tasks",
      method: "POST",
      headers: { "Content-Type": "application/json" },
      data: body,
      timeout: 10000,
      success: function (res) {
        var d = res.data || {};
        if (!d.ok) {
          my.showToast({ content: d.error || "操作失败", type: "fail" });
          return;
        }
        if (onOk) onOk(d);
      },
      fail: function () {
        my.showToast({ content: "网络异常", type: "fail" });
      },
    });
  },

  doCheckin: function () {
    var self = this;
    this.post(
      {
        action: "checkin",
        minutes: this.data.minutes,
        mood: this.data.mood || undefined,
      },
      function (d) {
        self.setData({ checkinMsg: d.message || "" });
        self.load();
      }
    );
  },

  setDoing: function (e) {
    var self = this;
    this.post(
      { action: "set_status", taskId: e.currentTarget.dataset.id, status: "doing" },
      function () {
        self.load();
      }
    );
  },

  setDone: function (e) {
    var self = this;
    var ds = e.currentTarget.dataset;
    this.post(
      {
        action: "set_status",
        taskId: ds.id,
        status: "done",
        // 手机上不弹输入框问实际工时，直接按预估记。
        // 想改实际工时去 Web 端——移动端为了一个数字多一次弹窗不值得
        actualHours: Number(ds.h) || undefined,
      },
      function (d) {
        if (d.message) my.showToast({ content: d.message, type: "success" });
        self.load();
      }
    );
  },

  setDropped: function (e) {
    var self = this;
    var id = e.currentTarget.dataset.id;
    my.confirm({
      title: "放弃这个任务？",
      content: "放弃后不再计入完成率，可以在 Web 端重新排",
      confirmButtonText: "放弃",
      cancelButtonText: "取消",
      success: function (r) {
        if (!r.confirm) return;
        self.post(
          { action: "set_status", taskId: id, status: "dropped" },
          function () {
            self.load();
          }
        );
      },
    });
  },

  openTasksWeb: function () {
    my.navigateTo({
      url:
        "/pages/webview/webview?url=" +
        encodeURIComponent(app.globalData.webBaseUrl + app.globalData.routes.tasks),
    });
  },
});
