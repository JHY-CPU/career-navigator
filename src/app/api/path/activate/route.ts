/**
 * 切换激活版本：POST /api/path/activate  { pathId }
 *
 * 回退到历史版本。不删除任何版本——用户可能改完又想改回来，
 * 保留全部历史比「确认删除」的对话框更省心。
 */
import { z } from "zod";
import { authedBody } from "@/lib/api/handler";
import { one, run, tx, nowIso } from "@/lib/db/query";
import { readActivePath, pathVersions } from "@/lib/domain/path-generate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const BodySchema = z.object({ pathId: z.string().min(1) });

export const POST = authedBody(BodySchema, ({ pathId }, user) => {
  return tx(() => {
    const target = one<{ id: string; version: number; title: string }>(
      `SELECT id, version, title FROM career_paths WHERE id = ? AND user_id = ?`,
      pathId,
      user.id
    );
    if (!target) throw new Error("路径版本不存在或无权访问");

    run(`UPDATE career_paths SET is_active = 0 WHERE user_id = ?`, user.id);
    run(
      `UPDATE career_paths SET is_active = 1, updated_at = ? WHERE id = ?`,
      nowIso(),
      pathId
    );

    return {
      ok: true,
      activated: { version: target.version, title: target.title },
      path: readActivePath(user.id),
      versions: pathVersions(user.id),
    };
  });
});
