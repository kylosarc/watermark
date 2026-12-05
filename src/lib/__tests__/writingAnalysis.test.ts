import { describe, expect, it } from 'vitest';
import {
  analyzeWriting,
  collectMetricDetail,
  suggestSynonyms,
  WRITING_LEXICON_COUNTS,
} from '../writingAnalysis';

const PROSE = [
  'The city was a jungle. Her eyes widened as she stared at the neon signs.',
  'She walked quickly through the rain, heart pounding. "I can\'t do this," she whispered softly.',
  'At the end of the day, she knew she had to try. The city was a jungle, and she was just another shadow.',
  'I knew the city was watching. She looked at the window. She looked at the door.',
  'The rain fell like a curtain of glass.',
].join(' ');

describe('analyzeWriting', () => {
  it('counts every word and content words separately', () => {
    const result = analyzeWriting(PROSE);
    const city = result.frequencies.find((entry) => entry.word === 'city');
    const contentCity = result.contentFrequencies.find((entry) => entry.word === 'city');
    const the = result.frequencies.find((entry) => entry.word === 'the');

    expect(result.words).toBeGreaterThan(50);
    expect(city?.count).toBe(3);
    expect(contentCity?.count).toBe(3);
    expect(the?.count).toBeGreaterThan(0);
    expect(result.contentFrequencies.some((entry) => entry.word === 'the')).toBe(false);
    expect(result.uniqueWords).toBeGreaterThan(20);
    expect(result.uniqueContentWords).toBeLessThan(result.uniqueWords);
  });

  it('finds nearby word echoes and repeated sentence openers', () => {
    const result = analyzeWriting(PROSE);

    expect(result.echoes.some((echo) => echo.word === 'looked')).toBe(true);
    expect(result.echoes.find((echo) => echo.word === 'looked')?.examples.length).toBeGreaterThan(0);
    expect(result.repeatedOpeners.some((opener) => opener.word === 'she')).toBe(true);
    expect(result.sentenceOpeners.length).toBeGreaterThanOrEqual(5);
  });

  it('detects third-person POV and excludes quoted dialogue by default', () => {
    const result = analyzeWriting(PROSE);

    expect(result.pov.detected).toBe('third');
    expect(result.pov.counts.third).toBeGreaterThan(result.pov.counts.first);
    expect(result.pov.dialogueExcluded).toBe(true);
    expect(result.pov.anomalies.some((anomaly) => anomaly.text.startsWith('I knew'))).toBe(true);
    expect(result.pov.anomalies.some((anomaly) => anomaly.text.includes("can't do this"))).toBe(false);
  });

  it('includes dialogue pronouns when dialogue exclusion is turned off', () => {
    const withDialogue = analyzeWriting(PROSE, { ignoreDialogue: false });
    const withoutDialogue = analyzeWriting(PROSE, { ignoreDialogue: true });

    expect(withDialogue.pov.counts.first).toBe(withoutDialogue.pov.counts.first + 1);
    expect(withDialogue.pov.anomalies.length).toBeGreaterThanOrEqual(withoutDialogue.pov.anomalies.length);
  });

  it('respects an explicitly chosen POV', () => {
    const result = analyzeWriting(PROSE, { pov: 'first' });

    expect(result.pov.choice).toBe('first');
    expect(result.pov.anomalies.length).toBeGreaterThan(0);
    expect(result.pov.anomalies.every((anomaly) => anomaly.expected === 'first')).toBe(true);
    expect(result.pov.anomalies.some((anomaly) => anomaly.found.includes('third'))).toBe(true);
  });

  it('flags clichés, body reactions, filter words and dialogue tag habits', () => {
    const result = analyzeWriting(PROSE);
    const labels = result.tics.map((entry) => entry.label);

    expect(result.cliches.some((entry) => entry.examples.some((example) => example.includes('end of the day')))).toBe(true);
    expect(labels).toContain('Body / reaction clichés');
    expect(labels).toContain('Filter words');
    expect(result.dialogue.saidBookisms.count).toBeGreaterThan(0);
    expect(result.dialogue.adverbTags.count).toBeGreaterThan(0);
    expect(result.dialogue.saidBookisms.examples.some((example) => example.includes('whispered'))).toBe(true);
  });

  it('counts abstraction, gloss and construction frames', () => {
    const result = analyzeWriting([
      'The weight of the silence was a fact.',
      'There was a chair by the door.',
      "There's a chair by the window.",
      'That was the architecture.',
      "That's the architecture too.",
      'I understood that she was leaving.',
      'A sluggish, faint, tidal whoosh filled the room.',
      'It was not only late but also cold.',
      'The sky was less like a sky than a bruise.',
      'I could feel the floor move.',
    ].join(' '));

    const keys = result.constructions.map((entry) => entry.key);
    expect(keys).toContain('abstract-of');
    expect(keys).toContain('existential-there');
    expect(keys).toContain('gloss-that-is');
    expect(keys).toContain('gloss-i-understood');
    expect(keys).toContain('adjective-stack');
    expect(keys).toContain('not-only-but-also');
    expect(keys).toContain('comparative-like');
    expect(keys).toContain('could-filter');
    expect(result.constructions.find((entry) => entry.key === 'existential-there')?.count).toBe(2);
    expect(result.constructions.find((entry) => entry.key === 'gloss-that-is')?.count).toBe(2);
  });

  it('counts contracted not-X-Y contrasts without counting unrelated next sentences', () => {
    const result = analyzeWriting([
      "It's not noise. It's a pattern.",
      "That's not a box. That's a file.",
      "They're not touching. They're reading the same screens.",
      "It isn't noise. It is a pattern.",
      "That wasn't a box. That was a file.",
      "They weren't touching. They were reading the same screens.",
      "We aren't a club. We are a floor.",
      "He was not needed here. That's different.",
      "He wasn't needed here. That was different.",
    ].join(' '));

    expect(result.notXY.strong).toBe(7);
    expect(result.notXY.byShape['it-is-not']).toBe(7);
  });

  it('counts not-X-Y constructions and suppresses common idioms', () => {
    const result = analyzeWriting([
      'It is not noise. It is a pattern.',
      'Not a cliff. A walk.',
      'It was not a ban, but a co-optation.',
      'Failure is when the structure stops moving, not when it flexes.',
      'It is not only late. It was cold.',
      'It was not really late. It was early.',
    ].join(' '));

    expect(result.notXY.strong).toBe(4);
    expect(result.notXY.suppressed).toBe(2);
    expect(result.notXY.total).toBe(6);
    expect(result.notXY.byShape['it-is-not']).toBe(3);
    expect(result.notXY.byShape['sentence-initial']).toBe(1);
    expect(result.notXY.byShape['not-but']).toBe(1);
    expect(result.notXY.byShape['not-after-comma']).toBe(1);
    expect(result.notXY.examples.length).toBe(4);
    expect(result.tics.some((tic) => tic.key === 'not-xy' && tic.count === 4)).toBe(true);
  });

  it('counts simile and metaphor candidates without claiming understanding', () => {
    const result = analyzeWriting(PROSE);

    expect(result.similes.count).toBeGreaterThan(0);
    expect(result.similes.examples.some((example) => example.includes('like a curtain'))).toBe(true);
    expect(result.metaphors.count).toBeGreaterThan(0);
    expect(result.metaphors.examples.some((example) => example.includes('was a jungle'))).toBe(true);
    expect(result.notes.some((note) => note.includes('not understood figurative meaning'))).toBe(true);
  });

  it('returns readability, rhythm, adverbs and nominalisation metrics', () => {
    const result = analyzeWriting(PROSE);

    expect(Number.isFinite(result.readability.fleschReadingEase)).toBe(true);
    expect(Number.isFinite(result.readability.fleschKincaidGrade)).toBe(true);
    expect(result.rhythm.total).toBeGreaterThan(5);
    expect(result.rhythm.short + result.rhythm.medium + result.rhythm.long + result.rhythm.veryLong).toBe(result.rhythm.total);
    expect(result.adverbs.total).toBeGreaterThanOrEqual(2);
    expect(result.adverbs.top.some((entry) => entry.word === 'quickly' || entry.word === 'softly')).toBe(true);
    expect(result.nominalizations.total).toBeGreaterThanOrEqual(0);
  });

  it('suggests offline alternatives for repeated common words', () => {
    const result = analyzeWriting(PROSE);
    const looked = result.synonyms.find((entry) => entry.word === 'looked');

    expect(looked?.suggestions.length).toBeGreaterThan(0);
    expect(suggestSynonyms('Looked')).toEqual(looked?.suggestions);
    expect(suggestSynonyms('not-in-the-map')).toEqual([]);
    expect(WRITING_LEXICON_COUNTS.synonyms).toBeGreaterThan(50);
  });

  it('handles empty input without throwing', () => {
    const result = analyzeWriting('');

    expect(result.words).toBe(0);
    expect(result.frequencies).toEqual([]);
    expect(result.echoes).toEqual([]);
    expect(result.pov.detected).toBe('none');
    expect(result.readability.fleschReadingEase).toBe(0);
    expect(result.dialogue.dialogueRatio).toBe(0);
  });
});

describe('collectMetricDetail', () => {
  it('returns full said-bookism matches, not just the summary examples', () => {
    const detail = collectMetricDetail(PROSE, 'said-bookisms');

    expect(detail).not.toBeNull();
    expect(detail?.matches.length).toBeGreaterThanOrEqual(1);
    expect(detail?.matches[0]).toMatchObject({
      line: expect.any(Number),
      term: expect.any(String),
      text: expect.any(String),
    });
    expect(detail?.stats.some((stat) => stat.label === 'Matches')).toBe(true);
  });

  it('returns a frequency table with all words', () => {
    const detail = collectMetricDetail(PROSE, 'frequency');

    expect(detail?.table?.columns).toEqual(['Word', 'Count', 'Per 1k', 'Content']);
    expect(detail?.table?.rows.some((row) => row[0] === 'city')).toBe(true);
    expect(detail?.table?.rows.some((row) => row[0] === 'the')).toBe(true);
  });

  it('returns every pair for a specific echo word', () => {
    const detail = collectMetricDetail(PROSE, 'echo:looked');

    expect(detail?.label).toBe('Echo: looked');
    expect(detail?.count).toBeGreaterThan(0);
    expect(detail?.matches.length).toBeGreaterThan(0);
    expect(detail?.matches[0].text).toContain('words apart');
  });

  it('returns POV anomalies with line numbers', () => {
    const detail = collectMetricDetail(PROSE, 'pov-anomalies');

    expect(detail?.count).toBeGreaterThan(0);
    expect(detail?.matches.some((match) => match.term.includes('expected'))).toBe(true);
    expect(detail?.matches.every((match) => match.line >= 1)).toBe(true);
  });

  it('includes suppressed not-X-Y candidates in the full list', () => {
    const detail = collectMetricDetail('It was not only late but also cold. It is not noise. It is a pattern.', 'not-xy');

    expect(detail).not.toBeNull();
    expect(detail?.matches.some((match) => match.term.includes('suppressed'))).toBe(true);
    expect(detail?.matches.some((match) => !match.term.includes('suppressed'))).toBe(true);
  });

  it('returns null for an unknown metric', () => {
    expect(collectMetricDetail(PROSE, 'not-a-metric')).toBeNull();
  });
});

describe('collectMetricDetail completeness', () => {
  it('does not cap the echo list to the summary size', () => {
    const words = Array.from({ length: 1100 }, (_, index) => `echo${String(index).padStart(4, '0')}`);
    const text = words.map((word) => `${word} ${word}`).join(' ');
    const detail = collectMetricDetail(text, 'word-echoes');

    expect(detail?.stats.find((stat) => stat.label === 'Echo words')?.value).toBe(1100);
    expect(detail?.stats.find((stat) => stat.label === 'Pairs')?.value).toBe(1100);
    expect(detail?.matches.length).toBe(1100);
  });
});

describe('metric registry', () => {
  it('has a detail collector for every clickable summary key', () => {
    const result = analyzeWriting(PROSE);
    const keys = [
      'pov', 'pov-anomalies', 'word-echoes', 'not-xy', 'cliches', 'similes',
      'metaphors', 'adverbs', 'dialogue', 'said-bookisms', 'adverb-tags', 'frequency',
      ...result.tics.map((hit) => hit.key),
      ...result.constructions.map((hit) => hit.key),
      ...result.echoes.slice(0, 3).map((echo) => `echo:${echo.word}`),
    ];

    for (const key of keys) {
      expect(collectMetricDetail(PROSE, key), key).not.toBeNull();
    }
  });
});
