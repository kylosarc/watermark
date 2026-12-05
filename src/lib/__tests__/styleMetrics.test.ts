import { describe, expect, it } from 'vitest';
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

  it('refuses to score a short sample', () => {
    const report = analyzeStylometry('This is too short to score.');

    expect(report.status).toBe('insufficient_length');
    expect(report.confidence).toBe('UNCALIBRATED');
    expect(report.score).toBeNull();
  });
});
