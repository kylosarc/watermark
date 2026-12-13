/**
 * Local stylometry gauge.
 *
 * This is a quantitative AI-style heuristic, not a watermark detector and not
 * an authorship test. It combines weighted phrase markers, sentence burstiness
 * and MATTR (moving-average type-token ratio). Short samples are explicitly
 * uncalibrated instead of being given a confident score.
 */

import { DEFAULT_STYLE_CRITERIA, type StyleCriteria } from './styleCriteria';

export type StyleConfidence = 'UNCALIBRATED' | 'CLEAN' | 'LOW' | 'MEDIUM' | 'HIGH';

export interface StyleMarkerSpan {
  start: number;
  end: number;
  line: number;
  sample: string;
}

export interface StyleMarker {
  label: string;
  count: number;
  weight: number;
  spans: StyleMarkerSpan[];
}

export interface StylometryReport {
  wordCount: number;
  sentenceCount: number;
  mattr: number;
  burstinessCv: number | null;
  markerCount: number;
  weightedMarkerCount: number;
  markerDensityPer100Words: number;
  markers: StyleMarker[];
  score: number | null;
  confidence: StyleConfidence;
  status: 'ok' | 'insufficient_length' | 'no_criteria';
  emDashCount: number;
  criteria: StyleCriteria;
  notes: string[];
}

export const STYLE_MIN_WORDS = 30;
export const STYLE_FULL_WEIGHT_WORDS = 100;

const WORD_RE = /[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)*/gu;

const MARKER_PATTERNS: Array<{ pattern: RegExp; label: string; weight: number }> = [
  { pattern: /\bdelve(?:s|d)?\s+into\b/giu, label: 'delve into', weight: 1.2 },
  { pattern: /\ba\s+testament\s+to\b/giu, label: 'a testament to', weight: 1.1 },
  { pattern: /\brich\s+tapestry(?:\s+of)?\b/giu, label: 'rich tapestry', weight: 1.3 },
  { pattern: /\bplays?\s+a\s+(?:pivotal|crucial|vital|key)\s+role\b/giu, label: 'plays a pivotal/crucial role', weight: 1.0 },
  { pattern: /\bin\s+(?:today'?s|the)\s+(?:(?:fast-paced|ever-evolving|digital|rapidly\s+changing)\s+)*(?:world|landscape|era|environment)\b/giu, label: "in today's fast-paced world/landscape", weight: 1.4 },
  { pattern: /\bit\s+is\s+(?:important|essential|crucial|worth\s+noting)\s+to\s+(?:note|remember|consider|highlight)\b/giu, label: 'it is important/crucial to note', weight: 0.9 },
  { pattern: /\bnot\s+only\b[\w\s,]+\bbut\s+(?:also\s+)?(?:serves\s+to|acts\s+as|highlights)\b/giu, label: 'not only ... but also serves to', weight: 0.8 },
  { pattern: /\bserve(?:s|d)?\s+as\s+a\s+(?:beacon|reminder|catalyst|cornerstone)\b/giu, label: 'serves as a beacon/catalyst/cornerstone', weight: 1.1 },
  { pattern: /\bunderscore(?:s|d)?\s+the\s+(?:importance|need|significance)\b/giu, label: 'underscores the importance/need', weight: 0.9 },
  { pattern: /\bfoster(?:s|ing|ed)?\s+a\s+(?:sense|culture|deeper\s+understanding)\b/giu, label: 'fosters a sense/culture', weight: 0.9 },
  { pattern: /\bseamlessly\s+(?:integrates?|integrated|blends?|combine[sd]?)\b/giu, label: 'seamlessly integrates/blends', weight: 1.0 },
  { pattern: /\bnavigat(?:e|ing|es|ed)\s+the\s+(?:complexities|intricacies|nuances)\b/giu, label: 'navigating the complexities/nuances', weight: 1.0 },
  { pattern: /\bmultifaceted\s+(?:nature|approach|landscape)\b/giu, label: 'multifaceted nature/approach', weight: 1.0 },
  { pattern: /\bharness(?:ing|ed|es)?\s+the\s+power\s+of\b/giu, label: 'harnessing the power of', weight: 1.0 },
  { pattern: /\ba\s+myriad\s+of\b/giu, label: 'a myriad of', weight: 0.8 },
  { pattern: /\bparadigm\s+shift\b/giu, label: 'paradigm shift', weight: 0.9 },
  { pattern: /\bholistic\s+(?:approach|view|perspective)\b/giu, label: 'holistic approach/perspective', weight: 0.9 },
  { pattern: /\bin\s+conclusion\b[,\s]/giu, label: 'in conclusion', weight: 0.8 },
  { pattern: /\bto\s+summarize\b[,\s]/giu, label: 'to summarize', weight: 0.8 },
  { pattern: /\bultimately\b[,\s]/giu, label: 'ultimately,', weight: 0.6 },
  { pattern: /\bfurthermore\b[,\s]/giu, label: 'furthermore,', weight: 0.6 },
  { pattern: /\bmoreover\b[,\s]/giu, label: 'moreover,', weight: 0.6 },
  { pattern: /\bas\s+an\s+ai\b/giu, label: 'as an AI', weight: 1.5 },
  { pattern: /\bi\s+hope\s+this\s+helps\b/giu, label: 'I hope this helps', weight: 1.2 },
  { pattern: /\bstands?\s+as\s+a\s+testament\b/giu, label: 'stands as a testament to', weight: 1.1 },
  { pattern: /\bmark(?:s|ing)?\s+an?\s+(?:indelible|pivotal|significant|new)\s+(?:moment|chapter|milestone)\b/giu, label: 'marking a pivotal moment/chapter', weight: 1.0 },
  { pattern: /\b(?:reflecting|symbolizing|showcasing|underscoring)\s+(?:the|a|its)\b/giu, label: 'shallow -ing analysis (reflecting/symbolizing)', weight: 0.9 },
  { pattern: /\b(?:nestled|vibrant|breathtaking)\b/giu, label: 'sales language (nestled/vibrant)', weight: 0.8 },
  { pattern: /\b(?:game[- ]changer|game-changing)\b/giu, label: 'game-changer', weight: 0.9 },
  { pattern: /\b(?:unparalleled|unprecedented)\b/giu, label: 'unparalleled/unprecedented', weight: 0.7 },
  { pattern: /\b(?:world-class|state-of-the-art|cutting-edge)\b/giu, label: 'world-class/state-of-the-art', weight: 0.8 },
  { pattern: /\b(?:revolutionary|groundbreaking)\b/giu, label: 'revolutionary/groundbreaking', weight: 0.6 },
  { pattern: /\b(?:leverag(?:e|ing|ed|es)|utiliz(?:e|ing|ed|es))\b/giu, label: 'leverage/utilize', weight: 0.8 },
  { pattern: /\bboasts?\b/giu, label: 'boasts (copula avoidance)', weight: 0.6 },
  { pattern: /\bit['’]?s\s+not\s+just\b/giu, label: "it's not just X, it's Y", weight: 0.8 },
  { pattern: /\b(?:not\s+just\b.{0,60}\bbut\s+also\b)/giu, label: 'not just X but also Y', weight: 0.8 },
  { pattern: /\bdive(?:s|d)?\s+into\b/giu, label: 'dive into', weight: 0.7 },
  { pattern: /\blet['’]?s\s+(?:dive\s+in|get\s+started)\b/giu, label: "let's dive in", weight: 0.7 },
  { pattern: /\bin\s+order\s+to\b/giu, label: 'in order to', weight: 0.6 },
  { pattern: /\bdue\s+to\s+the\s+fact\s+that\b/giu, label: 'due to the fact that', weight: 0.8 },
  { pattern: /\bit(?:['’]s| is)\s+worth\s+noting\s+that\b/giu, label: 'it is worth noting that', weight: 0.8 },
  { pattern: /\b(?:needless\s+to\s+say|it\s+goes\s+without\s+saying)\b/giu, label: 'needless to say', weight: 0.8 },
  { pattern: /\bthe\s+future\s+looks\s+bright\b/giu, label: 'the future looks bright', weight: 0.9 },
  { pattern: /\b(?:sure\s+thing!?|great\s+question!?|happy\s+to\s+help)\b/giu, label: 'assistant chatter (sure thing/great question)', weight: 0.6 },
  { pattern: /\b(?:in\s+summary|to\s+sum\s+up)\b[,\s]/giu, label: 'in summary / to sum up', weight: 0.6 },
  { pattern: /\b(?:a\s+wide\s+range\s+of|a\s+broad\s+range\s+of)\b/giu, label: 'a wide/broad range of', weight: 0.6 },
  { pattern: /\bwhen\s+it\s+comes\s+to\b/giu, label: 'when it comes to', weight: 0.5 },
  { pattern: /\bthe\s+fact\s+that\b/giu, label: 'the fact that', weight: 0.4 },
];

export interface BuiltInMarker {
  id: string;
  label: string;
  pattern: RegExp;
  weight: number;
}

function markerId(label: string): string {
  return `m-${label.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')}`;
}

export const BUILT_IN_MARKERS: BuiltInMarker[] = MARKER_PATTERNS.map((marker) => ({
  ...marker,
  id: markerId(marker.label),
}));

function tokenize(text: string): string[] {
  return [...text.matchAll(WORD_RE)].map((match) => match[0].toLowerCase().replace(/’/g, "'"));
}

function splitSentences(text: string): string[] {
  return text
    .split(/(?<=[.!?])\s+|\n+/u)
    .map((sentence) => sentence.trim())
    .filter((sentence) => sentence.length > 0);
}

function lineAt(text: string, offset: number): number {
  let line = 1;
  for (let index = 0; index < offset && index < text.length; index += 1) {
    if (text[index] === '\n') line += 1;
  }
  return line;
}

function snippet(text: string, start: number, end: number): string {
  const left = Math.max(0, start - 28);
  const right = Math.min(text.length, end + 28);
  return `${left > 0 ? '…' : ''}${text.slice(left, right).replace(/\s+/g, ' ').trim()}${right < text.length ? '…' : ''}`;
}

/** Moving-average type-token ratio across 50-word windows. */
export function computeMattr(words: string[], windowSize = 50): number {
  if (words.length === 0) return 0;
  const width = Math.max(1, Math.min(windowSize, words.length));
  if (words.length < windowSize) {
    return new Set(words).size / words.length;
  }
  let total = 0;
  let windows = 0;
  for (let start = 0; start + width <= words.length; start += 1) {
    total += new Set(words.slice(start, start + width)).size / width;
    windows += 1;
  }
  return windows > 0 ? total / windows : new Set(words).size / words.length;
}

function burstiness(sentences: string[]): number | null {
  const lengths = sentences
    .map((sentence) => tokenize(sentence).length)
    .filter((length) => length > 0);
  if (lengths.length < 2) return null;
  const mean = lengths.reduce((sum, length) => sum + length, 0) / lengths.length;
  if (mean <= 0) return null;
  const variance = lengths.reduce((sum, length) => sum + (length - mean) ** 2, 0) / lengths.length;
  return Math.sqrt(variance) / mean;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function addSpan(marker: StyleMarker, text: string, start: number, end: number): void {
  marker.count += 1;
  if (marker.spans.length < 6) {
    marker.spans.push({
      start,
      end,
      line: lineAt(text, start),
      sample: snippet(text, start, end),
    });
  }
}

function scanMarkers(
  text: string,
  criteria: StyleCriteria,
): { markers: StyleMarker[]; weighted: number; count: number; emDashCount: number } {
  const byLabel = new Map<string, StyleMarker>();
  const addMarker = (label: string, weight: number, start: number, end: number): void => {
    const existing = byLabel.get(label) ?? { label, count: 0, weight, spans: [] };
    addSpan(existing, text, start, end);
    byLabel.set(label, existing);
  };

  if (criteria.enabled['phrase-markers']) {
    for (const definition of BUILT_IN_MARKERS) {
      const override = criteria.markerOverrides[definition.id];
      if (override?.enabled === false) continue;
      const pattern = new RegExp(definition.pattern.source, definition.pattern.flags.includes('g') ? definition.pattern.flags : `${definition.pattern.flags}g`);
      let match: RegExpExecArray | null;
      while ((match = pattern.exec(text)) !== null) {
        if (match[0].length === 0) break;
        addMarker(
          override?.label?.trim() || definition.label,
          (override?.weight ?? definition.weight) * criteria.phraseSensitivity,
          match.index,
          match.index + match[0].length,
        );
      }
    }
  }

  if (criteria.enabled['custom-terms']) {
    for (const term of criteria.customTerms) {
      if (!term.enabled || !term.phrase.trim()) continue;
      const pattern = new RegExp(
        `\\b${escapeRegExp(term.phrase.trim()).replace(/\s+/g, '\\s+')}\\b`,
        'giu',
      );
      let match: RegExpExecArray | null;
      while ((match = pattern.exec(text)) !== null) {
        if (match[0].length === 0) break;
        addMarker(`Custom: ${term.label || term.phrase}`, term.weight, match.index, match.index + match[0].length);
      }
    }
  }

  const emDashCount = (text.match(/—/g) ?? []).length;
  if (criteria.enabled['em-dashes'] && emDashCount >= criteria.emDashThreshold) {
    let searchFrom = 0;
    while (true) {
      const index = text.indexOf('—', searchFrom);
      if (index === -1) break;
      addMarker('Em dash overuse', criteria.emDashWeight, index, index + 1);
      searchFrom = index + 1;
    }
  }

  const markers = [...byLabel.values()].sort(
    (a, b) => b.count * b.weight - a.count * a.weight || a.label.localeCompare(b.label),
  );
  return {
    markers,
    weighted: markers.reduce((sum, marker) => sum + marker.count * marker.weight, 0),
    count: markers.reduce((sum, marker) => sum + marker.count, 0),
    emDashCount,
  };
}

function confidenceFor(score: number): StyleConfidence {
  if (score >= 0.75) return 'HIGH';
  if (score >= 0.5) return 'MEDIUM';
  if (score >= 0.25) return 'LOW';
  return 'CLEAN';
}

export function analyzeStylometry(
  text: string,
  criteria: StyleCriteria = DEFAULT_STYLE_CRITERIA,
): StylometryReport {
  const words = tokenize(text);
  const sentences = splitSentences(text);
  const mattr = computeMattr(words);
  const cv = burstiness(sentences);
  const { markers, weighted, count, emDashCount } = scanMarkers(text, criteria);
  const density = words.length > 0 ? (weighted / words.length) * 100 : 0;
  const notes: string[] = [
    'A gauge, not a verdict. This does not detect SynthID, Claude marks or any vendor watermark.',
    'The score is a function of the enabled criteria, weights and thresholds. Compare scores only under the same settings.',
    'Phrase markers and rhythm can be deliberate style choices. Read the spans in context.',
  ];

  if (words.length < STYLE_MIN_WORDS) {
    return {
      wordCount: words.length,
      sentenceCount: sentences.length,
      mattr,
      burstinessCv: cv,
      markerCount: count,
      weightedMarkerCount: weighted,
      markerDensityPer100Words: density,
      markers,
      score: null,
      confidence: 'UNCALIBRATED',
      status: 'insufficient_length',
      emDashCount,
      criteria,
      notes: [
        `Uncalibrated below ${STYLE_MIN_WORDS} words; no score is reported.`,
        ...notes,
      ],
    };
  }

  const lexicalEnabled = criteria.enabled['phrase-markers']
    || criteria.enabled['custom-terms']
    || criteria.enabled['em-dashes'];
  const burstinessScore = criteria.enabled.burstiness && cv !== null
    ? (cv < 0.2 ? 0.95
      : cv < 0.35 ? 0.8
        : cv < 0.45 ? 0.5
          : cv < 0.6 ? 0.25
            : 0.05)
    : null;
  const ngramScore = lexicalEnabled
    ? (density >= 1.5 ? 1
      : density >= 0.75 ? 0.75
        : density >= 0.35 ? 0.45
          : density >= 0.15 ? 0.2
            : 0)
    : null;
  const diversityScore = criteria.enabled.mattr
    ? (mattr >= 0.68 && mattr <= 0.76 ? 0.4 : 0.1)
    : null;

  const components = [
    { value: burstinessScore, weight: 0.45, label: 'burstiness' },
    { value: ngramScore, weight: 0.45, label: 'markers' },
    { value: diversityScore, weight: 0.10, label: 'MATTR' },
  ].filter((component): component is { value: number; weight: number; label: string } => component.value !== null);

  const disabled = [
    !lexicalEnabled ? 'phrase, custom and em-dash markers' : '',
    !criteria.enabled.burstiness ? 'burstiness' : '',
    !criteria.enabled.mattr ? 'MATTR' : '',
  ].filter(Boolean);
  if (disabled.length > 0) notes.push(`Disabled criteria: ${disabled.join(', ')}.`);

  if (components.length === 0) {
    return {
      wordCount: words.length,
      sentenceCount: sentences.length,
      mattr,
      burstinessCv: cv,
      markerCount: count,
      weightedMarkerCount: weighted,
      markerDensityPer100Words: density,
      markers,
      score: null,
      confidence: 'UNCALIBRATED',
      status: 'no_criteria',
      emDashCount,
      criteria,
      notes: ['No assessment criteria are enabled. Enable at least one signal to calculate a score.', ...notes],
    };
  }

  const totalWeight = components.reduce((sum, component) => sum + component.weight, 0);
  const raw = components.reduce((sum, component) => sum + component.value * component.weight, 0) / totalWeight;
  const dampener = words.length >= STYLE_FULL_WEIGHT_WORDS
    ? 1
    : 0.55 + 0.45 * ((words.length - STYLE_MIN_WORDS) / (STYLE_FULL_WEIGHT_WORDS - STYLE_MIN_WORDS));
  const score = Math.max(0, Math.min(1, raw * dampener));

  return {
    wordCount: words.length,
    sentenceCount: sentences.length,
    mattr,
    burstinessCv: cv,
    markerCount: count,
    weightedMarkerCount: weighted,
    markerDensityPer100Words: density,
    markers,
    score,
    confidence: confidenceFor(score),
    status: 'ok',
    emDashCount,
    criteria,
    notes: [
      ...(words.length < STYLE_FULL_WEIGHT_WORDS
        ? [`Short sample (${words.length} words); score dampened toward zero until ${STYLE_FULL_WEIGHT_WORDS} words.`]
        : []),
      ...notes,
    ],
  };
}
