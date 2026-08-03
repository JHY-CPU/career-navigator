const config = require("./config");

App({
  globalData: {
    webBaseUrl: config.webBaseUrl,
    routes: config.routes,
  },

  onLaunch() {
    // 演示时能在控制台确认配置读到了
    console.log("[AI 职业导航] Web 服务地址：", config.webBaseUrl);
  },
});
