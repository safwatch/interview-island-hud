export interface ExtractedQuestion {
  text: string;
  source: 'selection' | 'hireflix' | 'dom' | 'fallback';
  confidence: 'high' | 'medium' | 'low';
}

const QUESTION_STARTERS =
  /^(tell me|describe|explain|walk me through|how (do|would|did|have)|what (is|are|was|would|do|did)|why (do|did|would|are)|share (a|an)|give (me )?an example|can you|have you ever|imagine|suppose|if you|ceritakan|jelaskan|bagaimana|mengapa|apa yang)/i;

const PRIORITY_SELECTORS = [
  // Hireflix & common one-way interview platforms
  '[data-testid*="question" i]',
  '[data-cy*="question" i]',
  '[class*="question-text" i]',
  '[class*="questionTitle" i]',
  '[class*="question_text" i]',
  '[class*="interview-question" i]',
  '[class*="prompt-text" i]',
  '[aria-label*="question" i]',
  // Semantic headings & prominent prompts
  'main h1',
  'main h2',
  'main h3',
  '[role="main"] h1',
  '[role="main"] h2',
  'article h1',
  'article h2',
  'h1',
  'h2',
  'h3',
  '[role="heading"]',
  'main p',
  '[class*="question" i]',
  '[class*="prompt" i]',
];

function isVisible(el: Element): boolean {
  const htmlEl = el as HTMLElement;
  if (!htmlEl.getBoundingClientRect) return false;
  const rect = htmlEl.getBoundingClientRect();
  if (rect.width < 40 || rect.height < 14) return false;
  if (rect.bottom < 0 || rect.top > window.innerHeight * 1.4) return false;

  const style = window.getComputedStyle(htmlEl);
  if (style.display === 'none' || style.visibility === 'hidden' || parseFloat(style.opacity) < 0.1) {
    return false;
  }
  return true;
}

function isInsideIgnoredContainer(el: Element): boolean {
  return Boolean(
    el.closest(
      '#interview-island-host, nav, header, footer, aside, script, style, noscript, button, [role="navigation"], [aria-hidden="true"]',
    ),
  );
}

function normalizeText(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

export function extractQuestionFromPage(): ExtractedQuestion | null {
  // 1. Prioritize active text selection
  const selection = window.getSelection()?.toString().trim() ?? '';
  if (selection.length >= 8) {
    return {
      text: normalizeText(selection).slice(0, 600),
      source: 'selection',
      confidence: 'high',
    };
  }

  const isHireflix = /hireflix\.com/i.test(window.location.hostname);
  const seen = new Set<string>();
  const scored: Array<{ text: string; score: number }> = [];

  for (const selector of PRIORITY_SELECTORS) {
    let nodes: NodeListOf<Element>;
    try {
      nodes = document.querySelectorAll(selector);
    } catch {
      continue;
    }

    for (const el of Array.from(nodes)) {
      if (isInsideIgnoredContainer(el) || !isVisible(el)) continue;

      const text = normalizeText((el as HTMLElement).innerText || el.textContent || '');
      if (text.length < 16 || text.length > 520) continue;
      if (seen.has(text)) continue;
      seen.add(text);

      let score = 0;
      const rect = el.getBoundingClientRect();
      const style = window.getComputedStyle(el);
      const fontSize = parseFloat(style.fontSize) || 14;

      // Strong signals
      if (text.includes('?')) score += 40;
      if (QUESTION_STARTERS.test(text)) score += 32;
      if (/question|prompt/i.test(el.className?.toString() || '') || el.matches('[data-testid*="question" i]')) {
        score += 36;
      }

      // Typography & prominence
      if (fontSize >= 22) score += 22;
      else if (fontSize >= 18) score += 14;
      else if (fontSize >= 15) score += 6;

      if (/^H[1-3]$/.test(el.tagName)) score += 16;

      // Viewport centrality (questions usually sit in upper/middle viewport)
      if (rect.top >= 40 && rect.top <= window.innerHeight * 0.72) score += 14;

      // Sweet-spot length for an interview question
      if (text.length >= 28 && text.length <= 260) score += 15;
      if (text.length > 360) score -= 10;

      // Penalize boilerplate / cookie / timer strings
      if (/cookie|privacy policy|terms of service|sign in|log in|microphone|camera check/i.test(text)) {
        score -= 50;
      }

      if (score > 15) {
        scored.push({ text, score });
      }
    }
  }

  scored.sort((a, b) => b.score - a.score);

  if (scored.length > 0) {
    const best = scored[0];
    return {
      text: best.text,
      source: isHireflix ? 'hireflix' : 'dom',
      confidence: best.score >= 55 ? 'high' : 'medium',
    };
  }

  // Fallback: grab visible main text snippet
  const mainEl = document.querySelector('main, [role="main"], article') as HTMLElement | null;
  const fallbackText = normalizeText(mainEl?.innerText || '').slice(0, 320);
  if (fallbackText.length >= 20) {
    return {
      text: fallbackText,
      source: 'fallback',
      confidence: 'low',
    };
  }

  return null;
}
