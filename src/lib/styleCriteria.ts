/**
 * User-adjustable AI-style assessment criteria.
 *
 * These settings only affect the local style gauge. They do not detect vendor
 * watermarks or prove authorship. Stored per browser; no network.
 */

export type StyleCriterionId =
  | 'phrase-markers'
  | 'em-dashes'
  | 'burstiness'
  | 'mattr'
  | 'custom-terms';

export interface BuiltInMarkerOverride {
  enabled?: boolean;
  label?: string;
  weight?: number;
}

export interface CustomStyleTerm {
  id: string;
  phrase: string;
  label: string;
  weight: number;
  enabled: boolean;
}

export interface StyleCriteria {
  version: 1;
  enabled: Record<StyleCriterionId, boolean>;
  emDashThreshold: number;
  emDashWeight: number;
  phraseSensitivity: number;
  markerOverrides: Record<string, BuiltInMarkerOverride>;
  customTerms: CustomStyleTerm[];
}

export const STYLE_CRITERIA_STORAGE_KEY = 'wm:styleCriteria';

export const DEFAULT_STYLE_CRITERIA: StyleCriteria = {
  version: 1,
  enabled: {
    'phrase-markers': true,
    'em-dashes': true,
    burstiness: true,
    mattr: true,
    'custom-terms': true,
  },
  emDashThreshold: 3,
  emDashWeight: 1,
  phraseSensitivity: 1,
  markerOverrides: {},
  customTerms: [],
};

export const STYLE_CRITERION_DEFS: { id: StyleCriterionId; label: string; detail: string }[] = [
  {
    id: 'phrase-markers',
    label: 'Built-in AI phrase markers',
    detail: 'Weighted phrases such as “in today’s fast-paced world” and “a testament to”.',
  },
  {
    id: 'em-dashes',
    label: 'Em dash overuse',
    detail: 'Flag repeated em dashes once the configured threshold is reached.',
  },
  {
    id: 'burstiness',
    label: 'Sentence burstiness',
    detail: 'Low variation in sentence length contributes to the score.',
  },
  {
    id: 'mattr',
    label: 'Vocabulary diversity (MATTR)',
    detail: 'Moving-average type-token ratio contributes to the score.',
  },
  {
    id: 'custom-terms',
    label: 'Custom dictionary',
    detail: 'Your own phrases, each with its own weight.',
  },
];

function clamp(value: number, min: number, max: number, fallback: number): number {
  return Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;
}

function normalizeTerm(raw: unknown): CustomStyleTerm | null {
  if (!raw || typeof raw !== 'object') return null;
  const term = raw as Partial<CustomStyleTerm>;
  const phrase = typeof term.phrase === 'string' ? term.phrase.trim() : '';
  if (!phrase) return null;
  return {
    id: typeof term.id === 'string' && term.id ? term.id : `term-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    phrase,
    label: typeof term.label === 'string' && term.label.trim() ? term.label.trim() : phrase,
    weight: clamp(Number(term.weight), 0.1, 5, 1),
    enabled: term.enabled !== false,
  };
}

export function normalizeStyleCriteria(raw: Partial<StyleCriteria> | null | undefined): StyleCriteria {
  const source = raw ?? {};
  const enabled = { ...DEFAULT_STYLE_CRITERIA.enabled };
  if (source.enabled && typeof source.enabled === 'object') {
    for (const def of STYLE_CRITERION_DEFS) {
      if (typeof source.enabled[def.id] === 'boolean') enabled[def.id] = source.enabled[def.id];
    }
  }
  const terms = Array.isArray(source.customTerms)
    ? source.customTerms.map(normalizeTerm).filter((term): term is CustomStyleTerm => term !== null).slice(0, 100)
    : [];
  const markerOverrides: Record<string, BuiltInMarkerOverride> = {};
  if (source.markerOverrides && typeof source.markerOverrides === 'object') {
    for (const [id, raw] of Object.entries(source.markerOverrides).slice(0, 200)) {
      if (!raw || typeof raw !== 'object') continue;
      const override = raw as BuiltInMarkerOverride;
      const next: BuiltInMarkerOverride = {};
      if (typeof override.enabled === 'boolean') next.enabled = override.enabled;
      if (typeof override.label === 'string' && override.label.trim()) next.label = override.label.trim().slice(0, 120);
      if (override.weight !== undefined) next.weight = clamp(Number(override.weight), 0.1, 5, 1);
      if (Object.keys(next).length > 0) markerOverrides[id] = next;
    }
  }
  return {
    version: 1,
    enabled,
    emDashThreshold: Math.round(clamp(Number(source.emDashThreshold), 1, 30, DEFAULT_STYLE_CRITERIA.emDashThreshold)),
    emDashWeight: clamp(Number(source.emDashWeight), 0.1, 3, DEFAULT_STYLE_CRITERIA.emDashWeight),
    phraseSensitivity: clamp(Number(source.phraseSensitivity), 0.25, 3, DEFAULT_STYLE_CRITERIA.phraseSensitivity),
    markerOverrides,
    customTerms: terms,
  };
}

function loadCriteria(): StyleCriteria {
  try {
    const raw = localStorage.getItem(STYLE_CRITERIA_STORAGE_KEY);
    return normalizeStyleCriteria(raw ? JSON.parse(raw) as Partial<StyleCriteria> : null);
  } catch {
    return normalizeStyleCriteria(null);
  }
}

let currentCriteria: StyleCriteria = loadCriteria();
const listeners = new Set<() => void>();

export function getStyleCriteria(): StyleCriteria {
  return currentCriteria;
}

export function storeStyleCriteria(criteria: Partial<StyleCriteria>): StyleCriteria {
  currentCriteria = normalizeStyleCriteria(criteria);
  try {
    localStorage.setItem(STYLE_CRITERIA_STORAGE_KEY, JSON.stringify(currentCriteria));
  } catch {
    // The in-memory settings still apply for this session.
  }
  for (const listener of listeners) listener();
  return currentCriteria;
}

export function resetStyleCriteria(): StyleCriteria {
  return storeStyleCriteria(DEFAULT_STYLE_CRITERIA);
}

export function subscribeStyleCriteria(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function newCustomTerm(phrase = ''): CustomStyleTerm {
  return {
    id: `term-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    phrase,
    label: phrase,
    weight: 1,
    enabled: true,
  };
}
