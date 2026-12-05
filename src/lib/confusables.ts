/**
 * Mixed-script and confusable-character detection.
 *
 * This is an inspection aid, not an auto-clean rule. Mixed-script words can be
 * legitimate names, transliterations, or multilingual text. Confusables are
 * flagged so a human can decide; the ASCII skeleton is a reading aid only.
 */

export interface ScriptCount {
  script: string;
  count: number;
}

export interface ConfusableSubstitution {
  char: string;
  codePoint: string;
  latin: string;
}

export interface ConfusableHit {
  word: string;
  index: number;
  scripts: string[];
  skeleton: string;
  substitutions: ConfusableSubstitution[];
  reason: 'mixed-script' | 'fullwidth';
}

export interface ConfusableReport {
  hits: ConfusableHit[];
  mixedScriptWords: number;
  fullwidthWords: number;
  totalWords: number;
  note: string;
}

const WORD_RE = /[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)*/gu;

// Curated Latin lookalikes. This is deliberately not exhaustive: the goal is to
// catch common substitutions, not to claim a complete Unicode confusables map.
const CONFUSABLES: Record<string, string> = {
  // Cyrillic uppercase
  'А': 'A', 'В': 'B', 'Е': 'E', 'К': 'K', 'М': 'M', 'Н': 'H', 'О': 'O',
  'Р': 'P', 'С': 'C', 'Т': 'T', 'Х': 'X', 'У': 'Y', 'І': 'I', 'Ѕ': 'S',
  'Ј': 'J', 'Ԁ': 'D', 'Ԛ': 'Q', 'Ԝ': 'W', 'Һ': 'H',
  // Cyrillic lowercase
  'а': 'a', 'е': 'e', 'о': 'o', 'р': 'p', 'с': 'c', 'у': 'y', 'х': 'x',
  'і': 'i', 'ѕ': 's', 'ј': 'j', 'ԁ': 'd', 'һ': 'h', 'ӏ': 'l', 'ԛ': 'q',
  'ԝ': 'w', 'ѵ': 'v', 'к': 'k', 'м': 'm', 'н': 'h', 'т': 't', 'в': 'b',
  // Greek uppercase
  'Α': 'A', 'Β': 'B', 'Ε': 'E', 'Ζ': 'Z', 'Η': 'H', 'Ι': 'I', 'Κ': 'K',
  'Μ': 'M', 'Ν': 'N', 'Ο': 'O', 'Ρ': 'P', 'Τ': 'T', 'Υ': 'Y', 'Χ': 'X',
  // Greek lowercase
  'α': 'a', 'ε': 'e', 'ι': 'i', 'κ': 'k', 'ν': 'v', 'ο': 'o', 'ρ': 'p',
  'τ': 't', 'υ': 'u', 'χ': 'x', 'ϲ': 'c', 'ϳ': 'j',
  // Common fullwidth handled arithmetically below.
};

function codePointLabel(codePoint: number): string {
  return `U+${codePoint.toString(16).toUpperCase().padStart(4, '0')}`;
}

function isFullwidth(codePoint: number): boolean {
  return codePoint >= 0xff01 && codePoint <= 0xff5e;
}

function fullwidthToAscii(codePoint: number): string {
  return String.fromCodePoint(codePoint - 0xfee0);
}

function scriptOf(codePoint: number): string | undefined {
  if (
    (codePoint >= 0x0041 && codePoint <= 0x005a) ||
    (codePoint >= 0x0061 && codePoint <= 0x007a) ||
    (codePoint >= 0x00c0 && codePoint <= 0x024f) ||
    (codePoint >= 0x1e00 && codePoint <= 0x1eff)
  ) return 'Latin';
  if ((codePoint >= 0x0400 && codePoint <= 0x052f) || (codePoint >= 0x2de0 && codePoint <= 0x2dff)) return 'Cyrillic';
  if ((codePoint >= 0x0370 && codePoint <= 0x03ff) || (codePoint >= 0x1f00 && codePoint <= 0x1fff)) return 'Greek';
  if (codePoint >= 0x0530 && codePoint <= 0x058f) return 'Armenian';
  if (codePoint >= 0x0590 && codePoint <= 0x05ff) return 'Hebrew';
  if (codePoint >= 0x0600 && codePoint <= 0x06ff) return 'Arabic';
  if (codePoint >= 0x0900 && codePoint <= 0x097f) return 'Devanagari';
  if (codePoint >= 0x3040 && codePoint <= 0x309f) return 'Hiragana';
  if (codePoint >= 0x30a0 && codePoint <= 0x30ff) return 'Katakana';
  if ((codePoint >= 0x4e00 && codePoint <= 0x9fff) || (codePoint >= 0x3400 && codePoint <= 0x4dbf)) return 'Han';
  if ((codePoint >= 0xac00 && codePoint <= 0xd7af) || (codePoint >= 0x1100 && codePoint <= 0x11ff)) return 'Hangul';
  if (codePoint >= 0x0e00 && codePoint <= 0x0e7f) return 'Thai';
  return undefined;
}

/** Detect mixed-script words and common Latin confusable substitutions. */
export function detectConfusables(text: string): ConfusableReport {
  const hits: ConfusableHit[] = [];
  let totalWords = 0;

  for (const match of text.matchAll(WORD_RE)) {
    totalWords += 1;
    const word = match[0];
    const scriptCounts = new Map<string, number>();
    const substitutions: ConfusableSubstitution[] = [];
    let skeleton = '';
    let hasFullwidth = false;

    for (const char of word) {
      const codePoint = char.codePointAt(0)!;
      if (isFullwidth(codePoint)) {
        hasFullwidth = true;
        const latin = fullwidthToAscii(codePoint);
        substitutions.push({ char, codePoint: codePointLabel(codePoint), latin });
        skeleton += latin;
        scriptCounts.set('Fullwidth', (scriptCounts.get('Fullwidth') ?? 0) + 1);
        continue;
      }
      const script = scriptOf(codePoint);
      if (script) scriptCounts.set(script, (scriptCounts.get(script) ?? 0) + 1);
      const latin = CONFUSABLES[char];
      if (latin) {
        substitutions.push({ char, codePoint: codePointLabel(codePoint), latin });
        skeleton += latin;
      } else {
        skeleton += char;
      }
    }

    const scripts = [...scriptCounts.keys()];
    const hasLatin = scripts.includes('Latin');
    const hasLookalikeScript = scripts.some((script) => script === 'Cyrillic' || script === 'Greek');
    const mixedScript = hasLatin && hasLookalikeScript;
    const fullwidthMixed = hasFullwidth;

    if (!mixedScript && !fullwidthMixed) continue;

    hits.push({
      word,
      index: match.index ?? 0,
      scripts,
      skeleton,
      substitutions,
      reason: fullwidthMixed ? 'fullwidth' : 'mixed-script',
    });
  }

  return {
    hits,
    mixedScriptWords: hits.filter((hit) => hit.reason === 'mixed-script').length,
    fullwidthWords: hits.filter((hit) => hit.reason === 'fullwidth').length,
    totalWords,
    note: 'Mixed-script and confusable findings are inspection prompts. Names, transliterations and multilingual text can be legitimate; nothing is changed automatically.',
  };
}
