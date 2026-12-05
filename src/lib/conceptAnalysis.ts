/**
 * Object and concept proximity.
 *
 * This is a deliberately approximate revision tool. It groups words into
 * writer-defined families, counts each family per chapter, and reports which
 * families keep appearing near one another. It is not semantic understanding.
 */

export interface ConceptFamily {
  id: string;
  label: string;
  terms: string[];
}

export interface ConceptChapterCount {
  title: string;
  count: number;
}

export interface ConceptFamilyStats {
  id: string;
  label: string;
  count: number;
  per1000: number;
  chapters: ConceptChapterCount[];
  firstChapter: string;
  lastChapter: string;
  maxGapWords: number;
}

export interface ConceptPair {
  a: string;
  b: string;
  aLabel: string;
  bLabel: string;
  count: number;
  averageDistance: number;
  examples: string[];
}

export interface ConceptReport {
  words: number;
  window: number;
  families: ConceptFamilyStats[];
  pairs: ConceptPair[];
  notes: string[];
}

/**
 * A compact default map. It is intentionally editable: replace or extend it
 * for the book at hand. When a term appears in more than one family, the first
 * family in this list owns it.
 */
export const DEFAULT_CONCEPT_FAMILIES: ConceptFamily[] = [
  {
    id: 'salt',
    label: 'Salt / mineral',
    terms: ['salt', 'salts', 'halite', 'mineral', 'minerals', 'rock', 'rocks', 'brine', 'saline', 'crystal', 'crystals', 'grit'],
  },
  {
    id: 'record',
    label: 'Record / form',
    terms: ['record', 'records', 'manifest', 'manifests', 'file', 'files', 'form', 'forms', 'signature', 'signatures', 'archive', 'archives', 'log', 'logs', 'ledger', 'page', 'pages', 'paper'],
  },
  {
    id: 'light',
    label: 'Light / dark',
    terms: ['light', 'lights', 'daylight', 'daylights', 'amber', 'glow', 'dark', 'darkness', 'shadow', 'shadows', 'lamp', 'sun'],
  },
  {
    id: 'membrane',
    label: 'Door / wall / link',
    terms: ['door', 'doors', 'wall', 'walls', 'window', 'windows', 'grille', 'link', 'seal', 'bulkhead', 'barrier', 'gate', 'gates'],
  },
  {
    id: 'machine',
    label: 'Machine / system',
    terms: ['machine', 'machines', 'system', 'systems', 'association', 'ade', 'sovereign', 'cluster', 'relay', 'console', 'engine'],
  },
  {
    id: 'air',
    label: 'Air / loop',
    terms: ['air', 'oxygen', 'co2', 'scrubber', 'scrubbers', 'ventilation', 'breathing', 'loop'],
  },
  {
    id: 'water',
    label: 'Water / flood',
    terms: ['water', 'aquifer', 'flood', 'sea', 'ocean', 'rain', 'river'],
  },
  {
    id: 'body',
    label: 'Body / hand',
    terms: ['hand', 'hands', 'palm', 'palms', 'eye', 'eyes', 'shoulder', 'shoulders', 'jaw', 'breath', 'chest', 'face', 'finger', 'fingers', 'arm', 'arms'],
  },
  {
    id: 'container',
    label: 'Mug / cup / tray',
    terms: ['mug', 'mugs', 'cup', 'cups', 'handle', 'handles', 'tumbler', 'tray', 'trays', 'bowl', 'plate'],
  },
  {
    id: 'chair',
    label: 'Chair / table',
    terms: ['chair', 'chairs', 'seat', 'seats', 'table', 'tables'],
  },
  {
    id: 'food',
    label: 'Food / ration',
    terms: ['food', 'bread', 'brick', 'loaf', 'mash', 'greens', 'tomato', 'tomatoes', 'ration', 'rations', 'coffee', 'chicory'],
  },
  {
    id: 'time',
    label: 'Time / count',
    terms: ['time', 'clock', 'sounding', 'noon', 'hour', 'hours', 'day', 'days', 'year', 'years', 'count', 'counts'],
  },
];

interface Chapter {
  title: string;
  start: number;
  end: number;
}

interface ConceptMatch {
  family: ConceptFamily;
  index: number;
  wordIndex: number;
  chapter: string;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function splitChapters(text: string): Chapter[] {
  const headingRe = /^##\s+(.+)$/gm;
  const headings: { title: string; index: number; end: number }[] = [];
  let match: RegExpExecArray | null;
  while ((match = headingRe.exec(text)) !== null) {
    headings.push({
      title: match[1].trim(),
      index: match.index,
      end: match.index + match[0].length,
    });
  }
  if (headings.length === 0) {
    return [{ title: 'Document', start: 0, end: text.length }];
  }
  return headings.map((heading, index) => ({
    title: heading.title,
    start: heading.end,
    end: index + 1 < headings.length ? headings[index + 1].index : text.length,
  }));
}

function chapterFor(index: number, chapters: Chapter[]): string {
  for (const chapter of chapters) {
    if (index >= chapter.start && index < chapter.end) return chapter.title;
  }
  return chapters[chapters.length - 1]?.title ?? 'Document';
}

function wordStarts(text: string): number[] {
  const starts: number[] = [];
  const re = /[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)*/gu;
  let match: RegExpExecArray | null;
  while ((match = re.exec(text)) !== null) starts.push(match.index);
  return starts;
}

function lowerBound(values: number[], target: number): number {
  let low = 0;
  let high = values.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (values[mid] < target) low = mid + 1;
    else high = mid;
  }
  return low;
}

export function analyzeConcepts(
  text: string,
  options: { families?: ConceptFamily[]; window?: number } = {},
): ConceptReport {
  const families = options.families ?? DEFAULT_CONCEPT_FAMILIES;
  const window = options.window ?? 50;
  const chapters = splitChapters(text);
  const starts = wordStarts(text);
  const words = starts.length;

  const termOwners = new Map<string, ConceptFamily>();
  for (const family of families) {
    for (const term of family.terms) {
      const key = term.toLowerCase();
      if (!termOwners.has(key)) termOwners.set(key, family);
    }
  }

  const terms = [...termOwners.keys()].sort((a, b) => b.length - a.length);
  if (terms.length === 0) {
    return {
      words,
      window,
      families: [],
      pairs: [],
      notes: [
        'No concept terms are configured.',
        `Proximity counts different-family matches within ${window} words.`,
        'Density and proximity are prompts to inspect, not verdicts.',
      ],
    };
  }
  const conceptRe = new RegExp(`\\b(?:${terms.map(escapeRegExp).join('|')})\\b`, 'gi');

  const matches: ConceptMatch[] = [];
  let match: RegExpExecArray | null;
  while ((match = conceptRe.exec(text)) !== null) {
    const family = termOwners.get(match[0].toLowerCase());
    if (!family) continue;
    matches.push({
      family,
      index: match.index,
      wordIndex: lowerBound(starts, match.index),
      chapter: chapterFor(match.index, chapters),
    });
  }

  const familyStats: ConceptFamilyStats[] = families
    .map((family) => {
      const own = matches.filter((entry) => entry.family.id === family.id);
      const chapterCounts = new Map<string, number>();
      for (const entry of own) {
        chapterCounts.set(entry.chapter, (chapterCounts.get(entry.chapter) ?? 0) + 1);
      }
      let maxGapWords = 0;
      for (let index = 1; index < own.length; index += 1) {
        maxGapWords = Math.max(maxGapWords, own[index].wordIndex - own[index - 1].wordIndex);
      }
      return {
        id: family.id,
        label: family.label,
        count: own.length,
        per1000: words > 0 ? (own.length / words) * 1000 : 0,
        chapters: [...chapterCounts.entries()].map(([title, count]) => ({ title, count })),
        firstChapter: own[0]?.chapter ?? '',
        lastChapter: own[own.length - 1]?.chapter ?? '',
        maxGapWords,
      };
    })
    .filter((entry) => entry.count > 0)
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));

  const pairMap = new Map<
    string,
    { a: ConceptFamily; b: ConceptFamily; count: number; distance: number; examples: string[] }
  >();

  for (let index = 0; index < matches.length; index += 1) {
    for (let ahead = index + 1; ahead < matches.length; ahead += 1) {
      const gap = matches[ahead].wordIndex - matches[index].wordIndex;
      if (gap > window) break;
      if (matches[index].family.id === matches[ahead].family.id) continue;
      const [a, b] = [matches[index].family, matches[ahead].family].sort((x, y) =>
        x.id.localeCompare(y.id),
      );
      const key = `${a.id}|${b.id}`;
      let entry = pairMap.get(key);
      if (!entry) {
        entry = { a, b, count: 0, distance: 0, examples: [] };
        pairMap.set(key, entry);
      }
      entry.count += 1;
      entry.distance += gap;
      if (entry.examples.length < 3) {
        const from = Math.max(0, matches[index].index - 36);
        const to = Math.min(text.length, matches[ahead].index + 36);
        entry.examples.push(`…${text.slice(from, to).replace(/\s+/g, ' ')}…`);
      }
    }
  }

  const pairs: ConceptPair[] = [...pairMap.values()]
    .map((entry) => ({
      a: entry.a.id,
      b: entry.b.id,
      aLabel: entry.a.label,
      bLabel: entry.b.label,
      count: entry.count,
      averageDistance: entry.count > 0 ? entry.distance / entry.count : 0,
      examples: entry.examples,
    }))
    .sort((a, b) => b.count - a.count || a.aLabel.localeCompare(b.aLabel))
    .slice(0, 20);

  return {
    words,
    window,
    families: familyStats,
    pairs,
    notes: [
      'Concept families are approximate; a word belongs to the first family that lists it.',
      `Proximity counts different-family matches within ${window} words.`,
      'Density and proximity are prompts to inspect, not verdicts.',
    ],
  };
}
