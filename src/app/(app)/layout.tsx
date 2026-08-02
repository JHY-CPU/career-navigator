/**
 * 登录后页面的共享布局：左侧导航 + 右侧内容区
 *
 * 用路由组 (app) 包起来，这样首页和注册页不会带上导航。
 */
import { Nav } from "@/components/shell/nav";

export default function AppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="flex min-h-full flex-1 flex-col lg:flex-row">
      <Nav />
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}
