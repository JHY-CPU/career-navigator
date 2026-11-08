import type { NextConfig } from "next";
import path from "node:path";

/**
 * 生产安全响应头
 *
 * 全部对 /(.*) 生效，静态资源与 API 都覆盖。
 *
 * CSP 里必须保留 'unsafe-inline'：Next.js 会在 HTML 里内联 scripts
 * （bootstrap / flight 数据）与 style，去掉会直接白屏。没有引入
 * 'unsafe-eval'——本项目不需要 eval，加上只会白白放大 XSS 影响面。
 * frame-ancestors 'none' 与 X-Frame-Options: DENY 同时给出，兼容旧浏览器。
 */
const SECURITY_HEADERS = [
  {
    key: "Strict-Transport-Security",
    value: "max-age=63072000; includeSubDomains; preload",
  },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=()",
  },
  {
    key: "Content-Security-Policy",
    value: [
      "default-src 'self'",
      "script-src 'self' 'unsafe-inline'",
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob:",
      "font-src 'self' data:",
      "connect-src 'self'",
      "frame-ancestors 'none'",
      "base-uri 'self'",
      "form-action 'self'",
    ].join("; "),
  },
];

const nextConfig: NextConfig = {
  // 家目录里有一个游离的 package-lock.json，会让 Next 把工作区根目录推断错。
  // 显式钉死在本项目目录。
  outputFileTracingRoot: path.resolve(__dirname),

  async headers() {
    return [
      {
        source: "/(.*)",
        headers: SECURITY_HEADERS,
      },
    ];
  },
};

export default nextConfig;
