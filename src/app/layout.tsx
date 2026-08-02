import type { Metadata, Viewport } from "next";
import "./globals.css";

// 刻意不用 next/font/google：构建期要联网拉字体，国内网络容易失败或超时；
// 且 Geist 无中文字形。改用系统中文字体栈，零网络依赖。

export const metadata: Metadata = {
  title: "启航 · AI 职业导航与终身学习伙伴",
  description:
    "以大模型为内核的 AI 职业导航系统：动态职业画像、3-5 年成长路径、职场场景模拟训练与长期陪伴。",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-CN" className="h-full antialiased">
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
