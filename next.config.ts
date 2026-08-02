import type { NextConfig } from "next";
import path from "node:path";

const nextConfig: NextConfig = {
  // 家目录里有一个游离的 package-lock.json，会让 Next 把工作区根目录推断错。
  // 显式钉死在本项目目录。
  outputFileTracingRoot: path.resolve(__dirname),
};

export default nextConfig;
