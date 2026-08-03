const config = require("./config");

App({
  globalData: {
    webBaseUrl: config.webBaseUrl,
    routes: config.routes,
  },

  onLaunch() {
    console.log("[AI 职业导航] Web 服务地址：", config.webBaseUrl);
  },
});
