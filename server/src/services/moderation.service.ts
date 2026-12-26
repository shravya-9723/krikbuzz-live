import { callLlmText, getLlmConfig } from './ai.service';

export interface ModerationResult {
  allowed: boolean;
  reason?: string;
  source: 'rules' | 'llm' | 'fallback';
}

// Strict deterministic fallback patterns targeting clearly abusive, hateful,
// threatening, or inappropriate content while allowing normal cricket criticism
// (e.g. "poor bowling", "terrible shot", "bad umpire call", "what a collapse").
const BLOCKED_RULES: readonly { pattern: RegExp; reason: string }[] = [
  {
    pattern:
      /\b(kill yourself|kys|i will kill you|going to kill you|shoot you|bomb the stadium|i will hurt you|stab you|murder you)\b/i,
    reason: 'Threats of violence or self-harm are not allowed.',
  },
  {
    pattern:
      /\b(fuck you|fucking idiot|motherfucker|asshole|bastard|bitch|cunt|slut|whore|dickhead|piece of shit|retard(?:ed)?)\b/i,
    reason: 'Abusive or profane insults are not allowed.',
  },
  {
    pattern:
      /\b(nigger|nigga|faggot|kike|chink|spic|paki|go back to your country|hate all (?:muslims|hindus|christians|jews|indians|australians|blacks|whites))\b/i,
    reason: 'Hate speech or slurs are not allowed.',
  },
  {
    pattern: /\b(send nudes|onlyfans\.com|porn|explicit sex)\b/i,
    reason: 'Inappropriate or explicit content is not allowed.',
  },
];

/**
 * Checks a chat message against the safe deterministic moderation policy.
 */
export function runDeterministicModeration(text: string): ModerationResult {
  const normalized = text.replace(/\s+/g, ' ').trim();

  for (const rule of BLOCKED_RULES) {
    if (rule.pattern.test(normalized)) {
      return {
        allowed: false,
        reason: rule.reason,
        source: 'rules',
      };
    }
  }

  return { allowed: true, source: 'rules' };
}

/**
 * Moderates a fan chat message BEFORE persistence or Socket.IO broadcast.
 * Uses deterministic safety rules first, then optional LLM moderation when configured,
 * falling back cleanly to the deterministic decision if the LLM is unavailable or fails.
 */
export async function moderateChatMessage(text: string): Promise<ModerationResult> {
  const baseline = runDeterministicModeration(text);
  if (!baseline.allowed) {
    return baseline;
  }

  const config = getLlmConfig();
  if (!config) {
    return { allowed: true, source: 'fallback' };
  }

  const systemInstruction =
    'You are a cricket fan-chat moderator. Allow normal cricket discussion, banter, and criticism of play (e.g. "poor bowling", "awful shot", "team collapsed"). Reject ONLY hate speech, slurs, harassment, threats of violence, self-harm, or sexually explicit content. Respond with strictly valid JSON: {"allowed": true} or {"allowed": false, "reason": "short reason"}.';

  try {
    const raw = await callLlmText(
      systemInstruction,
      JSON.stringify({ message: text }),
      Math.min(config.timeoutMs, 4000)
    );
    const jsonMatch = raw.match(/\{[\s\S]*\}/);
    if (!jsonMatch) {
      return { allowed: true, source: 'fallback' };
    }
    const parsed = JSON.parse(jsonMatch[0]) as { allowed?: unknown; reason?: unknown };
    if (typeof parsed.allowed === 'boolean') {
      if (!parsed.allowed) {
        return {
          allowed: false,
          reason:
            typeof parsed.reason === 'string' && parsed.reason.trim()
              ? parsed.reason.trim()
              : 'Message violates community guidelines.',
          source: 'llm',
        };
      }
      return { allowed: true, source: 'llm' };
    }
    return { allowed: true, source: 'fallback' };
  } catch {
    return { allowed: true, source: 'fallback' };
  }
}
