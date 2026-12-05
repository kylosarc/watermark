import { describe, expect, it } from 'vitest';
import { detectCarrierFormat, inspectContainerCarriers } from '../containerCarriers';

const PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAGHRFWHRDb21tZW50AHRyYWNraW5nLXBheWxvYWSKzwabAAAAGWNhQlhDMlBBIG1hbmlmZXN0IHBsYWNlaG9sZGVyMMYLVQAAAA1JREFUeJxj+M/A8B8ABQAB/4mZPR0AAAAASUVORK5CYII=';

function pngBytes(): Uint8Array {
  const binary = atob(PNG_BASE64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

function textBytes(value: string): Uint8Array {
  return new TextEncoder().encode(value);
}

describe('inspectContainerCarriers', () => {
  it('finds PNG text and C2PA carriers with offsets', () => {
    const inventory = inspectContainerCarriers(pngBytes());

    expect(inventory.format).toBe('png');
    const text = inventory.carriers.find((carrier) => carrier.category === 'text');
    const c2pa = inventory.carriers.find((carrier) => carrier.category === 'c2pa');

    expect(text?.label).toContain('tEXt');
    expect(text?.offset).toBeGreaterThan(8);
    expect(c2pa?.label).toContain('caBX');
    expect(c2pa?.size).toBeGreaterThan(12);
  });

  it('finds SVG metadata, comments, scripts and event handlers', () => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg"><metadata>secret</metadata><!-- note --><script>alert(1)</script><rect onclick="x()" /></svg>';
    const inventory = inspectContainerCarriers(textBytes(svg));

    expect(inventory.format).toBe('svg');
    expect(inventory.carriers.some((carrier) => carrier.category === 'metadata')).toBe(true);
    expect(inventory.carriers.some((carrier) => carrier.category === 'comment')).toBe(true);
    expect(inventory.carriers.filter((carrier) => carrier.category === 'script').length).toBeGreaterThanOrEqual(2);
  });

  it('detects image signatures and falls back for unknown data', () => {
    expect(detectCarrierFormat(pngBytes())).toBe('png');
    expect(detectCarrierFormat(textBytes('GIF89a'))).toBe('gif');
    expect(detectCarrierFormat(new Uint8Array([1, 2, 3]))).toBe('unknown');
    expect(inspectContainerCarriers(new Uint8Array([1, 2, 3])).note).toBeDefined();
  });

  it('notes formats whose carrier offsets are not parsed yet', () => {
    const tiff = new Uint8Array([0x49, 0x49, 0x2a, 0x00, 0, 0, 0, 0]);
    const inventory = inspectContainerCarriers(tiff);

    expect(inventory.format).toBe('tiff');
    expect(inventory.carriers).toEqual([]);
    expect(inventory.note).toContain('not parsed');
  });
});
