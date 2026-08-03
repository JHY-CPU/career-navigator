/** 打卡：POST /api/checkin  { minutes, mood?, note? } */
import { z } from "zod";
import { authedBody } from "@/lib/api/handler";
import { saveCheckin } from "@/lib/domain/tasks";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const MOODS = [
  { key: "great", label: "状态很好", emoji: "🚀" },
  { key: "ok", label: "还行", emoji: "🙂" },
  { key: "tired", label: "有点累", emoji: "😮‍💨" },
  { key: "stuck", label: "卡住了", emoji: "😣" },
  { key: "anxious", label: "有点焦虑", emoji: "😰" },
] as const;

const BodySchema = z.object({
  minutes: z.number().int().min(0).max(1440),
  mood: z.enum(["great", "ok", "tired", "stuck", "anxious"]).optional(),
  note: z.string().max(500).optional(),
});

export const POST = authedBody(BodySchema, (input, user) => {
  const stats = saveCheckin(user.id, input);

  // 情绪信号交给陪伴层用。这里只给即时反馈，不做说教
  let response: string;
  if (input.mood === "stuck") {
    response =
      "卡住了先别硬扛。去 AI 伙伴那里说说卡在哪，比自己耗一晚上有用。";
  } else if (input.mood === "anxious") {
    response =
      `记下来了。你已经连续 ${stats.streak} 天了——焦虑往往来自看不到进展，但你的记录是有进展的。`;
  } else if (stats.streak >= 7) {
    response = `连续 ${stats.streak} 天。这个稳定性比任何单周的强度都值钱。`;
  } else {
    response = `打卡完成，连续 ${stats.streak} 天。`;
  }

  return { ok: true, stats, response, moods: MOODS };
});
