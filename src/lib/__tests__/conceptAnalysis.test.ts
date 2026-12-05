import { describe, expect, it } from 'vitest';
import { analyzeConcepts } from '../conceptAnalysis';

const TEXT = [
  '## ONE',
  'The salt was on the table. The mug sat beside the salt.',
  'Jordan set the chair by the door. The door was salt-white.',
  '## TWO',
  'The record was open. The salt was on the manifest.',
  'The chair stayed empty. The mug was gone.',
].join('\n');

describe('analyzeConcepts', () => {
  it('counts families, chapters and per-1000 density', () => {
    const report = analyzeConcepts(TEXT);
    const salt = report.families.find((family) => family.id === 'salt');
    const record = report.families.find((family) => family.id === 'record');
    const chair = report.families.find((family) => family.id === 'chair');

    expect(salt?.count).toBeGreaterThan(2);
    expect(salt?.chapters.length).toBe(2);
    expect(record?.count).toBeGreaterThan(1);
    expect(chair?.count).toBeGreaterThan(1);
    expect(report.words).toBeGreaterThan(20);
  });

  it('finds close pairs and reports distance and examples', () => {
    const report = analyzeConcepts(TEXT, { window: 20 });

    expect(report.pairs.length).toBeGreaterThan(0);
    expect(report.pairs[0].count).toBeGreaterThan(0);
    expect(report.pairs[0].averageDistance).toBeGreaterThanOrEqual(0);
    expect(report.pairs[0].examples.length).toBeGreaterThan(0);
  });

  it('accepts a custom family map', () => {
    const report = analyzeConcepts(TEXT, {
      families: [{ id: 'custom', label: 'Custom', terms: ['salt'] }],
    });

    expect(report.families).toHaveLength(1);
    expect(report.families[0].id).toBe('custom');
    expect(report.pairs).toHaveLength(0);
  });

  it('handles an empty family list without scanning empty matches', () => {
    const report = analyzeConcepts(TEXT, { families: [] });

    expect(report.families).toEqual([]);
    expect(report.pairs).toEqual([]);
    expect(report.notes[0]).toBe('No concept terms are configured.');
  });

  it('handles empty input', () => {
    const report = analyzeConcepts('');

    expect(report.words).toBe(0);
    expect(report.families).toEqual([]);
    expect(report.pairs).toEqual([]);
  });
});
