import { describe, expect, it } from 'vitest';
import {
  cleanHiddenCharacters,
  cleanPresetOptions,
  defaultHiddenCleanOptions,
  formatCodePoint,
  scanHiddenCharacters,
} from '../textForensics';

describe('scanHiddenCharacters', () => {
  it('finds zero-width and look-alike space code points with positions', () => {
    const scan = scanHiddenCharacters('a\u200Bb\u00A0c');

    expect(scan.totalSignals).toBe(2);
    expect(scan.byCategory['zero-width']).toBe(1);
    expect(scan.byCategory['unusual-space']).toBe(1);
    expect(scan.characterCount).toBe(5);

    const zeroWidth = scan.findings.find((finding) => finding.codePoint === 0x200b);
    expect(zeroWidth?.codePointLabel).toBe('U+200B');
    expect(zeroWidth?.name).toBe('ZERO WIDTH SPACE');
    expect(zeroWidth?.occurrences[0]).toMatchObject({ index: 1, line: 1, column: 2 });
  });

  it('reports tag characters separately', () => {
    const scan = scanHiddenCharacters(`x${String.fromCodePoint(0xe0041)}y`);
    const tag = scan.findings.find((finding) => finding.category === 'tag-char');

    expect(scan.totalSignals).toBe(1);
    expect(tag?.codePoint).toBe(0xe0041);
    expect(tag?.escaped).toBe('\\u{E0041}');
  });

  it('reports normalization state', () => {
    expect(scanHiddenCharacters('é').normalization.form).toBe('NFC');
    expect(scanHiddenCharacters('e\u0301').normalization.form).toBe('NFD');
  });

  it('formats code points consistently', () => {
    expect(formatCodePoint(0x0a)).toBe('U+000A');
    expect(formatCodePoint(0xe0041)).toBe('U+E0041');
  });
});

describe('cleanHiddenCharacters', () => {
  it('removes zero-width characters and replaces unusual spaces', () => {
    const result = cleanHiddenCharacters('a\u200Bb\u00A0c');

    expect(result.text).toBe('ab c');
    expect(result.removed['zero-width']).toBe(1);
    expect(result.replaced['unusual-space']).toBe(1);
    expect(result.before.totalSignals).toBe(2);
    expect(result.after.totalSignals).toBe(0);
    expect(result.changes).toEqual([
      { index: 1, category: 'zero-width', kind: 'removed', before: '\u200B', after: '' },
      { index: 3, category: 'unusual-space', kind: 'replaced', before: '\u00A0', after: ' ' },
    ]);
    expect(result.changesTruncated).toBe(false);
  });

  it('respects disabled categories', () => {
    const options = { ...defaultHiddenCleanOptions(), 'zero-width': false };
    const result = cleanHiddenCharacters('a\u200Bb', options);

    expect(result.text).toBe('a\u200Bb');
    expect(result.totalChanged).toBe(0);
  });

  it('keeps variation selectors by default', () => {
    const options = defaultHiddenCleanOptions();
    const result = cleanHiddenCharacters(`a\uFE0Fb`, options);

    expect(options['variation-selector']).toBe(false);
    expect(result.text).toBe('a\uFE0Fb');
  });

  it('offers safe, strict and maximum presets with different scopes', () => {
    const safe = cleanPresetOptions('safe');
    const strict = cleanPresetOptions('strict');
    const maximum = cleanPresetOptions('maximum');

    expect(safe['zero-width']).toBe(true);
    expect(safe['bidi-control']).toBe(false);
    expect(safe['unusual-space']).toBe(false);
    expect(strict['bidi-control']).toBe(true);
    expect(strict['variation-selector']).toBe(false);
    expect(maximum['variation-selector']).toBe(true);
  });

  it('keeps unusual spaces in safe mode but normalizes them in strict mode', () => {
    const safe = cleanHiddenCharacters('a\u00A0b', cleanPresetOptions('safe'));
    const strict = cleanHiddenCharacters('a\u00A0b', cleanPresetOptions('strict'));

    expect(safe.text).toBe('a\u00A0b');
    expect(strict.text).toBe('a b');
  });

  it('preserves emoji ZWJ sequences and script joiners by default', () => {
    const options = { ...defaultHiddenCleanOptions(), 'zero-width': true };
    const family = '👨\u200D👩\u200D👧';
    const persian = 'می\u200Cروم';
    const free = 'a\u200Db';

    const familyResult = cleanHiddenCharacters(family, options);
    const persianResult = cleanHiddenCharacters(persian, options);
    const freeResult = cleanHiddenCharacters(free, options);

    expect(familyResult.text).toBe(family);
    expect(familyResult.preservedContextual).toBe(2);
    expect(persianResult.text).toBe(persian);
    expect(persianResult.preservedContextual).toBe(1);
    expect(freeResult.text).toBe('ab');
    expect(freeResult.preservedContextual).toBe(0);
  });

  it('preserves valid paired bidi embeddings but removes overrides', () => {
    const options = { ...defaultHiddenCleanOptions(), 'bidi-control': true };
    const paired = 'a\u202Btext\u202Cb';
    const override = 'a\u202Eb';

    const pairedResult = cleanHiddenCharacters(paired, options);
    const overrideResult = cleanHiddenCharacters(override, options);
    const aggressive = cleanHiddenCharacters(paired, options, { preserveContextual: false });

    expect(pairedResult.text).toBe(paired);
    expect(pairedResult.preservedContextual).toBe(2);
    expect(overrideResult.text).toBe('ab');
    expect(aggressive.text).toBe('atextb');
  });

  it('preserves emoji variation selectors but not free-floating ones', () => {
    const options = { ...defaultHiddenCleanOptions(), 'variation-selector': true };

    expect(cleanHiddenCharacters('❤\uFE0F', options).text).toBe('❤\uFE0F');
    expect(cleanHiddenCharacters('a\uFE0Fb', options).text).toBe('ab');
  });
});
