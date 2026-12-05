import { describe, expect, it } from 'vitest';
import { MAX_SANITIZE_BYTES, canSanitizeSize, sanitizeImageBytes } from '../sanitize';

// A 1x1 PNG containing a tEXt chunk and a synthetic caBX (C2PA) carrier.
const FIXTURE_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAGHRFWHRDb21tZW50AHRyYWNraW5nLXBheWxvYWSKzwabAAAAGWNhQlhDMlBBIG1hbmlmZXN0IHBsYWNlaG9sZGVyMMYLVQAAAA1JREFUeJxj+M/A8B8ABQAB/4mZPR0AAAAASUVORK5CYII=';

function fixtureBytes(): Uint8Array {
  const binary = atob(FIXTURE_BASE64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

describe('sanitizeImageBytes', () => {
  it('removes container metadata and C2PA, then re-scans the cleaned bytes', async () => {
    const result = await sanitizeImageBytes(fixtureBytes());

    expect(result.format).toBe('png');
    expect(result.originalSize).toBeGreaterThan(result.cleanedSize);
    expect(result.bytesRemoved).toBeGreaterThan(0);
    expect(result.removedMetadata).toContain('Text metadata');
    expect(result.removedMetadata).toContain('Content Credentials (C2PA)');
    expect(result.beforeMetadataTypes.some((type) => /c2pa|content credential/i.test(type))).toBe(true);
    expect(result.afterMetadataTypes.some((type) => /c2pa|content credential/i.test(type))).toBe(false);
    expect(result.beforeSha256).not.toBe(result.afterSha256);
    expect(result.cleanedBytes.length).toBe(result.cleanedSize);
    expect(result.beforeCarriers.carriers.some((carrier) => carrier.category === 'c2pa')).toBe(true);
    expect(result.afterCarriers.carriers).toEqual([]);
    expect(result.warnings.some((warning) => warning.includes('does not remove pixel watermarks'))).toBe(true);
  });

  it('can preserve the C2PA carrier on request and says so', async () => {
    const result = await sanitizeImageBytes(fixtureBytes(), { preserveContentCredentials: true });

    expect(result.afterMetadataTypes.some((type) => /c2pa|content credential/i.test(type))).toBe(true);
    expect(result.warnings.some((warning) => warning.includes('C2PA was preserved'))).toBe(true);
    expect(result.warnings.some((warning) => warning.includes('may no longer validate'))).toBe(true);
    expect(result.afterCarriers.carriers.some((carrier) => carrier.category === 'c2pa')).toBe(true);
  });

  it('enforces the browser-side size ceiling', () => {
    expect(canSanitizeSize(1)).toBe(true);
    expect(canSanitizeSize(MAX_SANITIZE_BYTES)).toBe(true);
    expect(canSanitizeSize(MAX_SANITIZE_BYTES + 1)).toBe(false);
    expect(canSanitizeSize(0)).toBe(false);
  });

  it('rejects formats it cannot rewrite', async () => {
    await expect(sanitizeImageBytes(new Uint8Array([1, 2, 3, 4]))).rejects.toThrow(
      'not supported for lossless metadata removal',
    );
  });
});
