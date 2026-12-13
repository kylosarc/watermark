import { describe, expect, it } from 'vitest';
import { DEFAULT_STYLE_CRITERIA } from '../styleCriteria';
import { STYLE_MIN_WORDS, analyzeStylometry, computeMattr } from '../styleMetrics';

const AI_TEXT = [
  "In today's fast-paced world, it is important to note that teams should leverage a holistic approach.",
  'Furthermore, we must delve into the complexities of this ever-evolving landscape.',
  'Moreover, this serves as a testament to the pivotal role of seamless integration.',
  'In conclusion, the future looks bright, and we must harness the power of a myriad of voices.',
  'Ultimately, a rich tapestry of perspectives underscores the importance of moving forward.',
  'In summary, it is worth noting that a wide range of stakeholders must foster a sense of shared purpose.',
].join(' ');

const HUMAN_TEXT = [
  'The train was late again.',
  'Mira waited on the platform, counting the same three pigeons until the board changed.',
  'When it finally arrived, she found a seat by the window and watched the city slide past in long, gray strips.',
  'A man across the aisle ate an apple very slowly.',
  'She thought about the letter in her bag.',
  'At the next stop, two teenagers got on, arguing about a film neither of them had finished.',
].join(' ');

describe('computeMattr', () => {
  it('separates repetitive and varied vocabulary', () => {
    const repetitive = computeMattr(Array(100).fill('same'));
    const varied = computeMattr(Array.from({ length: 100 }, (_, index) => `word${index}`));

    expect(repetitive).toBeCloseTo(0.02, 5);
    expect(varied).toBe(1);
  });
});

describe('analyzeStylometry', () => {
  it('flags a sample with dense formulaic markers more strongly than plain prose', () => {
    const ai = analyzeStylometry(AI_TEXT);
    const human = analyzeStylometry(HUMAN_TEXT);

    expect(ai.wordCount).toBeGreaterThan(STYLE_MIN_WORDS);
    expect(ai.markerCount).toBeGreaterThan(3);
    expect(ai.markers[0].spans.length).toBeGreaterThan(0);
    expect(ai.markers[0].spans[0].sample.length).toBeGreaterThan(0);
    expect(ai.score).not.toBeNull();
    expect(human.score).not.toBeNull();
    expect(ai.score!).toBeGreaterThan(human.score!);
    expect(ai.confidence).not.toBe('CLEAN');
  });

  it('reports MATTR, burstiness and marker density', () => {
    const report = analyzeStylometry(AI_TEXT);

    expect(report.mattr).toBeGreaterThan(0);
    expect(report.burstinessCv).not.toBeNull();
    expect(report.markerDensityPer100Words).toBeGreaterThan(0);
    expect(report.status).toBe('ok');
    expect(report.notes.some((note) => note.includes('not a verdict'))).toBe(true);
  });

  it('honours em-dash and phrase-marker toggles', () => {
    const text = `${AI_TEXT} — — — —`;
    const enabled = analyzeStylometry(text);
    const withoutEmDashes = analyzeStylometry(text, {
      ...DEFAULT_STYLE_CRITERIA,
      enabled: { ...DEFAULT_STYLE_CRITERIA.enabled, 'em-dashes': false },
    });
    const withoutPhrases = analyzeStylometry(text, {
      ...DEFAULT_STYLE_CRITERIA,
      enabled: { ...DEFAULT_STYLE_CRITERIA.enabled, 'phrase-markers': false },
    });

    expect(enabled.markers.some((marker) => marker.label === 'Em dash overuse')).toBe(true);
    expect(withoutEmDashes.markers.some((marker) => marker.label === 'Em dash overuse')).toBe(false);
    expect(enabled.markers.some((marker) => marker.label.includes('delve'))).toBe(true);
    expect(withoutPhrases.markers.some((marker) => marker.label.includes('delve'))).toBe(false);
  });

  it('applies built-in marker overrides by stable id', () => {
    const disabled = analyzeStylometry(AI_TEXT, {
      ...DEFAULT_STYLE_CRITERIA,
      markerOverrides: { 'm-delve-into': { enabled: false } },
    });
    const renamed = analyzeStylometry(AI_TEXT, {
      ...DEFAULT_STYLE_CRITERIA,
      markerOverrides: { 'm-delve-into': { label: 'My delve tell', weight: 3 } },
    });

    expect(disabled.markers.some((marker) => marker.label.includes('delve'))).toBe(false);
    expect(renamed.markers.some((marker) => marker.label === 'My delve tell' && marker.weight === 3)).toBe(true);
  });

  it('adds custom dictionary terms with their own weight', () => {
    const text = `${AI_TEXT} A custom tell appears here. A custom tell appears again.`;
    const withTerm = analyzeStylometry(text, {
      ...DEFAULT_STYLE_CRITERIA,
      customTerms: [{ id: 'tell', phrase: 'custom tell', label: 'My tell', weight: 2.5, enabled: true }],
    });
    const withoutTerm = analyzeStylometry(text, {
      ...DEFAULT_STYLE_CRITERIA,
      customTerms: [{ id: 'tell', phrase: 'custom tell', label: 'My tell', weight: 2.5, enabled: false }],
    });
    const marker = withTerm.markers.find((entry) => entry.label === 'Custom: My tell');

    expect(marker?.count).toBe(2);
    expect(marker?.weight).toBe(2.5);
    expect(withoutTerm.markers.some((entry) => entry.label === 'Custom: My tell')).toBe(false);
    expect(withTerm.weightedMarkerCount).toBeGreaterThan(withoutTerm.weightedMarkerCount);
  });

  it('reports no criteria instead of inventing a score when every signal is off', () => {
    const report = analyzeStylometry(AI_TEXT, {
      ...DEFAULT_STYLE_CRITERIA,
      enabled: {
        'phrase-markers': false,
        'em-dashes': false,
        burstiness: false,
        mattr: false,
        'custom-terms': false,
      },
    });

    expect(report.status).toBe('no_criteria');
    expect(report.confidence).toBe('UNCALIBRATED');
    expect(report.score).toBeNull();
    expect(report.notes[0]).toContain('No assessment criteria');
  });

  it('refuses to score a short sample', () => {
    const report = analyzeStylometry('This is too short to score.');

    expect(report.status).toBe('insufficient_length');
    expect(report.confidence).toBe('UNCALIBRATED');
    expect(report.score).toBeNull();
  });
});
