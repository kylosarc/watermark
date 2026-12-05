import { describe, expect, it } from 'vitest';
import { detectConfusables } from '../confusables';

describe('detectConfusables', () => {
  it('flags a mixed Latin/Cyrillic word and builds a Latin skeleton', () => {
    const report = detectConfusables('Open p\u0430ypal now');
    const hit = report.hits[0];

    expect(report.hits).toHaveLength(1);
    expect(hit.word).toBe('p\u0430ypal');
    expect(hit.reason).toBe('mixed-script');
    expect(hit.scripts).toEqual(expect.arrayContaining(['Latin', 'Cyrillic']));
    expect(hit.skeleton).toBe('paypal');
    expect(hit.substitutions[0]).toMatchObject({ char: '\u0430', latin: 'a' });
  });

  it('flags Greek lookalikes and fullwidth words', () => {
    const greek = detectConfusables('\u0391lpha');
    const fullwidth = detectConfusables('\uFF50\uFF41\uFF59\uFF50\uFF41\uFF4C');

    expect(greek.hits[0].skeleton).toBe('Alpha');
    expect(greek.hits[0].reason).toBe('mixed-script');
    expect(fullwidth.hits[0].reason).toBe('fullwidth');
    expect(fullwidth.hits[0].skeleton).toBe('paypal');
  });

  it('does not flag ordinary Latin, accented Latin, or all-Cyrillic words', () => {
    const report = detectConfusables('hello café naïve привет');
    expect(report.hits).toEqual([]);
    expect(report.totalWords).toBe(4);
  });

  it('reports counts and keeps the note honest', () => {
    const report = detectConfusables('p\u0430ypal and \uFF50\uFF41\uFF59');
    expect(report.mixedScriptWords).toBe(1);
    expect(report.fullwidthWords).toBe(1);
    expect(report.note).toContain('nothing is changed automatically');
  });
});
