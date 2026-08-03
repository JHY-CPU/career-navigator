/**
 * 长期记忆管理：POST /api/companion/memory
 *
 * 记忆是用户的资产，必须可查、可改、可删。
 * 这不只是隐私合规要求——AI 记错了一件事却改不掉，
 * 会让后面所有建议都跟着偏。
 */
import { z } from "zod";
import { authedBody } from "@/lib/api/handler";
import {
  addMemory,
  updateMemory,
  deleteMemory,
  listMemories,
} from "@/lib/domain/companion";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const BodySchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("add"),
    kind: z.enum(["preference", "fact", "goal", "emotion_pattern"]),
    content: z.string().min(2).max(200),
  }),
  z.object({
    action: z.literal("update"),
    memoryId: z.string().min(1),
    content: z.string().min(2).max(200).optional(),
    pinned: z.boolean().optional(),
  }),
  z.object({ action: z.literal("delete"), memoryId: z.string().min(1) }),
]);

export const POST = authedBody(BodySchema, (input, user) => {
  if (input.action === "add") {
    addMemory(user.id, input.kind, input.content, "用户手动添加");
  } else if (input.action === "update") {
    updateMemory(user.id, input.memoryId, {
      content: input.content,
      pinned: input.pinned,
    });
  } else {
    deleteMemory(user.id, input.memoryId);
  }

  return { ok: true, memories: listMemories(user.id) };
});
