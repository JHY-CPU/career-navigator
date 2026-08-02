/** 趋势分析：GET /api/trends */
import { authed } from "@/lib/api/handler";
import {
  roleTrends,
  skillTrends,
  familyStats,
  decayWarnings,
  userPosition,
  DATA_DISCLAIMER,
} from "@/lib/domain/trends";
import { currentSkills } from "@/lib/domain/profile";
import { DIMENSIONS } from "@/lib/domain/dimensions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = authed((user) => {
  const skills = skillTrends();
  const mySkills = currentSkills(user.id);

  return {
    ok: true,
    dimensions: DIMENSIONS,
    roles: roleTrends(),
    skills: skills.map((s) => ({
      ...s,
      /** 我自己在这个技能上的分数，没评过为 null */
      myScore: mySkills[s.id] ?? null,
    })),
    families: familyStats(),
    decay: decayWarnings(user.id),
    me: userPosition(user.id),
    disclaimer: DATA_DISCLAIMER,
  };
});
