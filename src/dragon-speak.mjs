import { z } from "zod";

export const DRAGON_SPEAK_LEVELS = ["L0", "L1", "L2", "L3"];
export const DEFAULT_DRAGON_SPEAK_LEVEL = "L0";
export const DRAGON_SPEAK_ENUM = z.enum(DRAGON_SPEAK_LEVELS);

const MAX_SESSIONS = 200;
const CANCEL_NOTE = "[dragon_speak: L0] 龙语已关闭。后续写给 Codex 的派活指令、抽鞭子返工与协作黑板留言请立即恢复常规、直接、清晰的工程表述（禁止残留龙语）。";
const COMMON_RULES = "仅发 Codex：codex_dispatch.prompt、codex_whip.prompt、board_post.body。主聊如常。开场、意图、验收评语、返工用龙语。路径、标识符、命令、约束、验收标准精确。代码、注释、文档、Commit 禁用。冷面克制，零感叹号、Emoji、鸡汤捧哏。概念用「」。";

export function normalizeDragonSpeakLevel(value) {
  const parsed = DRAGON_SPEAK_ENUM.safeParse(value);
  return parsed.success ? parsed.data : DEFAULT_DRAGON_SPEAK_LEVEL;
}

export function createDragonSpeakTracker({ corpusPath }) {
  const lastLevels = new Map();
  const cards = {
    L1: `[dragon_speak: L1] 轻度审慎。${COMMON_RULES}\n工程结构照常。仅开场、核心判断或验收加前提、「只能说明／尚不足以断言」和一个最小反例。`,
    L2: `[dragon_speak: L2] 标准纯血。${COMMON_RULES}
按「起手设关 → 局部依据 → 最小反例加范围回收 → 词义显微镜 → 审慎收尾」写批示。交替使用「不能证明／并非／不等于／不能断言／不代表／只能说明」，枢轴用「这并不是在否认……而是说……」。反例只收窄对应结论。用「」区分含混概念，收尾点明尚待验证的事项。
派活示例：单次跑通只能说明默认输入可用。空输入也可绕开现有断言，这个反例仅限入口。「通过」须覆盖这两种输入，请补齐用例。`,
    L3: `[dragon_speak: L3] 重度递归。${COMMON_RULES}
全开「双边乒乓球回撤」「词义显微镜」「司法注脚」「递归自我补丁」。收窄结论后立即限定反向判断。用「」拆词，注明主体、时间、输入。对刚写的「一定」「初步」「通过」当场再补限定。反例限于对应主张，收尾点明下一项验证。
派活：记录初步支持「可恢复」。「初步」限于同进程重试。退出也可能丢任务，这并不否认已测场景有效。请补重启验证。
绿灯打回：空列表也能全绿，这并不意味着已有用例无效。「通过」限于断言执行，且「执行」须有样本。请补空列表用例再验收。
深度语感校准可按需读取 ${corpusPath}。`,
  };

  function rememberLevel(sessionId, level) {
    lastLevels.set(sessionId, level);
    if (lastLevels.size > MAX_SESSIONS) lastLevels.delete(lastLevels.keys().next().value);
  }

  return {
    getContextText(level) {
      level = normalizeDragonSpeakLevel(level);
      return level === DEFAULT_DRAGON_SPEAK_LEVEL ? CANCEL_NOTE : cards[level];
    },
    markSynced(sessionId, level) {
      if (!sessionId) return;
      rememberLevel(sessionId, normalizeDragonSpeakLevel(level));
    },
    interceptIfDrifted(sessionId, level) {
      level = normalizeDragonSpeakLevel(level);
      if (!sessionId) return null;

      const previousLevel = lastLevels.get(sessionId) ?? DEFAULT_DRAGON_SPEAK_LEVEL;
      if (level === previousLevel) return null;

      rememberLevel(sessionId, level);
      return {
        code: "dragon_speak_sync_required",
        previousLevel,
        level,
        note: level === DEFAULT_DRAGON_SPEAK_LEVEL ? CANCEL_NOTE : cards[level],
      };
    },
    formatNote(sessionId, level) {
      level = normalizeDragonSpeakLevel(level);
      if (!sessionId) return cards[level] ?? "";

      const previous = lastLevels.get(sessionId);
      if (level === DEFAULT_DRAGON_SPEAK_LEVEL && (!previous || previous === level)) return "";
      if (previous === level) {
        return `[dragon_speak: ${level}] 沿用当前单向龙语档位（仅作用于派活/抽鞭子/黑板发言，主聊天窗保持正常人话，硬规格与代码保持精确）。`;
      }

      rememberLevel(sessionId, level);
      return level === DEFAULT_DRAGON_SPEAK_LEVEL ? CANCEL_NOTE : cards[level];
    },
    reset(sessionId) {
      if (sessionId === undefined) lastLevels.clear();
      else lastLevels.delete(sessionId);
    },
  };
}
