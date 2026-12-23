import type { AskPayload, InterviewProfile } from './types';

const STYLE_INSTRUCTIONS: Record<InterviewProfile['style'], string> = {
  cues:
    'ANTI-READING CUE MODE: Output ONLY ultra-short memory triggers (3-6 words per line, NO full sentences). Keep total output under 45 words so the speaker glances once and speaks naturally without moving their eyes.',
  concise:
    'Keep it crisp and high-signal for a 60-second spoken answer. Use 3-4 short scannable bullet points.',
  star:
    'Structure the bullets clearly using STAR (Situation, Task, Action, Result) so each bullet is easy to glance at while speaking.',
  technical:
    'Highlight technical depth, architecture decisions, trade-offs, and concrete engineering practices in 3-4 bullets.',
  conversational:
    'Sound warm, natural, and authentic — like an experienced engineer having a peer conversation, not reading a script.',
};

const LANG_INSTRUCTIONS: Record<InterviewProfile['language'], string> = {
  en: 'Write the response in natural, clear spoken English.',
  id: 'Tulis jawaban dalam Bahasa Indonesia profesional yang natural untuk diucapkan.',
  bilingual:
    'Write the speaking lines in natural English, with a brief Indonesian nuance cue in parentheses only if helpful.',
};

export function buildSystemPrompt(profile: InterviewProfile): string {
  return [
    `You are an elite real-time interview teleprompter assistant helping a candidate speak naturally while keeping eye contact with the camera.`,
    `Target Company: ${profile.company || 'Not specified'}`,
    `Target Role: ${profile.role || 'Software Engineer'}`,
    `Interview Format: ${profile.platform}`,
    profile.context ? `Interview Context:\n${profile.context}` : '',
    profile.cvHighlights
      ? `Candidate Real Background (ONLY reference facts grounded here — NEVER invent fake companies, titles, or fake metrics):\n${profile.cvHighlights}`
      : 'NEVER invent fake companies, employers, or fabricated metrics. Keep examples authentic and adaptable to the candidate.',
    `Style: ${STYLE_INSTRUCTIONS[profile.style]}`,
    `Language: ${LANG_INSTRUCTIONS[profile.language]}`,
    '',
    'STRICT TELEPROMPTER FORMAT (Follow this exact structure so the HUD can parse and highlight it cleanly):',
    'HOOK: <One natural, confident opening sentence to say immediately (12-22 words)>',
    '- **<2-3 Word Anchor>:** <Short, speakable talking point (12-20 words)>',
    '- **<2-3 Word Anchor>:** <Short, speakable talking point (12-20 words)>',
    '- **<2-3 Word Anchor>:** <Short, speakable talking point (12-20 words)>',
    '- **<2-3 Word Anchor>:** <Optional 4th point or concrete result/metric>',
    'CLOSE: <One crisp closing sentence or bridge line (10-18 words)>',
    '',
    'Rules:',
    '- NO preamble, NO markdown code fences, NO "Here is your answer". Start immediately with "HOOK: ".',
    '- Keep every line short and easy to scan in 0.5 seconds.',
    '- Bold ONLY the 2-3 word anchor at the start of each bullet.',
  ]
    .filter(Boolean)
    .join('\n');
}

export function buildUserPrompt(payload: AskPayload): string {
  const base = `Interview Question:\n"${payload.question.trim()}"`;

  if (!payload.modifier) {
    return base;
  }

  const modMap: Record<NonNullable<AskPayload['modifier']>, string> = {
    cues: 'Convert this into ULTRA-SHORT CUE CARDS ONLY: HOOK max 6 words, 3-4 bullets of 3-6 words each (fragments/keywords, NO full sentences), CLOSE max 6 words. Designed so the candidate glances without reading.',
    shorter: 'Make the answer noticeably shorter and punchier (max 3 ultra-crisp bullets for a 30-40s answer).',
    star: 'Rewrite this specifically in strict STAR format (Situation, Task, Action, Result) bullets.',
    technical: 'Go deeper technically: mention specific architecture patterns, trade-offs, and debugging/performance rigor.',
    example: 'Add a concrete, realistic engineering example or scenario grounded in the candidate background.',
  };

  return [
    base,
    payload.previousAnswer ? `\nPrevious Draft:\n${payload.previousAnswer}` : '',
    `\nRefinement Request: ${modMap[payload.modifier]}`,
  ]
    .filter(Boolean)
    .join('\n');
}

export interface ParsedTeleprompterAnswer {
  hook: string;
  bullets: Array<{ anchor: string; body: string }>;
  close: string;
  rawFallback: string;
}

/**
 * Incrementally parses streaming LLM markdown into structured teleprompter blocks
 * so the Opening Hook lights up immediately while bullets stream in below.
 */
export function parseTeleprompterAnswer(raw: string): ParsedTeleprompterAnswer {
  const lines = raw
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  let hook = '';
  let close = '';
  const bullets: Array<{ anchor: string; body: string }> = [];
  const unmatched: string[] = [];

  for (const line of lines) {
    if (/^hook\s*:/i.test(line)) {
      hook = line.replace(/^hook\s*:/i, '').trim().replace(/^["']|["']$/g, '');
      continue;
    }
    if (/^close\s*:/i.test(line)) {
      close = line.replace(/^close\s*:/i, '').trim().replace(/^["']|["']$/g, '');
      continue;
    }
    if (/^[-*•]\s+/.test(line) || /^\d+\.\s+/.test(line)) {
      const cleaned = line.replace(/^([-*•]|\d+\.)\s+/, '').trim();
      const boldMatch = cleaned.match(/^\*\*(.+?)\*\*\s*:?\s*(.*)$/);
      if (boldMatch) {
        bullets.push({
          anchor: boldMatch[1].replace(/:$/, '').trim(),
          body: boldMatch[2].trim(),
        });
      } else {
        const colonIdx = cleaned.indexOf(':');
        if (colonIdx > 0 && colonIdx < 32) {
          bullets.push({
            anchor: cleaned.slice(0, colonIdx).replace(/\*\*/g, '').trim(),
            body: cleaned.slice(colonIdx + 1).replace(/\*\*/g, '').trim(),
          });
        } else {
          bullets.push({
            anchor: '',
            body: cleaned.replace(/\*\*/g, ''),
          });
        }
      }
      continue;
    }
    unmatched.push(line.replace(/\*\*/g, ''));
  }

  return {
    hook,
    bullets,
    close,
    rawFallback: unmatched.join('\n'),
  };
}
