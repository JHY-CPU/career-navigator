/**
 * 支付宝小程序配置
 *
 * webBaseUrl 改成你的 Web 服务地址。开发者工具里可用 localhost，
 * 真机预览需要局域网 IP 或内网穿透地址（小程序有域名白名单限制）。
 */
module.exports = {
  webBaseUrl: "http://localhost:3000",

  /** webview 承载的页面，与 Web 端路由一致 */
  routes: {
    dashboard: "/dashboard",
    profile: "/profile",
    path: "/path",
    tasks: "/tasks",
    trends: "/trends",
    scenarios: "/scenarios",
    growth: "/growth",
    companion: "/companion",
    ethics: "/ethics",
  },
};
