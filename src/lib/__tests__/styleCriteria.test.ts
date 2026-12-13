import { describe, expect, it } from 'vitest';
import { DEFAULT_STYLE_CRITERIA, normalizeStyleCriteria } from '../styleCriteria';

describe('normalizeStyleCriteria', () => {
  it('clamps numbers and preserves valid toggles', () => {
    const criteria = normalizeStyleCriteria({
      ...DEFAULT_STYLE_CRITERIA,
      emDashThreshold: 999,
      emDashWeight: -4,
      phraseSensitivity: 20,
      enabled: { ...DEFAULT_STYLE_CRITERIA.enabled, 'em-dashes': false },
    });

    expect(criteria.emDashThreshold).toBe(30);
    expect(criteria.emDashWeight).toBe(0.1);
    expect(criteria.phraseSensitivity).toBe(3);
    expect(criteria.enabled['em-dashes']).toBe(false);
  });

  it('normalizes built-in marker overrides and custom terms', () => {
    const criteria = normalizeStyleCriteria({
      ...DEFAULT_STYLE_CRITERIA,
      markerOverrides: {
        'm-delve-into': { enabled: false, label: '  My tell  ', weight: 8 },
        '': { enabled: true },
      },
      customTerms: [
        { id: 'one', phrase: '  synergy  ', label: '', weight: 9, enabled: true },
        { id: 'two', phrase: '   ', label: '', weight: 1, enabled: true },
      ],
    });

    expect(criteria.markerOverrides['m-delve-into']).toEqual({
      enabled: false,
      label: 'My tell',
      weight: 5,
    });
    expect(criteria.customTerms).toHaveLength(1);
    expect(criteria.customTerms[0]).toMatchObject({
      phrase: 'synergy',
      label: 'synergy',
      weight: 5,
      enabled: true,
    });
  });
});
