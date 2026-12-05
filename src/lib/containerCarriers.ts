/**
 * Best-effort container-carrier inventory for supported image formats.
 *
 * This reports where metadata/C2PA carriers live in the container. It does not
 * parse every metadata dialect, decode pixels, or verify a C2PA signature.
 */

export type CarrierCategory =
  | 'c2pa'
  | 'exif'
  | 'xmp'
  | 'iptc'
  | 'icc'
  | 'text'
  | 'comment'
  | 'timestamp'
  | 'metadata'
  | 'script'
  | 'other';

export interface ContainerCarrier {
  id: string;
  label: string;
  category: CarrierCategory;
  offset: number;
  size: number;
  detail?: string;
}

export type CarrierFormat = 'png' | 'jpeg' | 'webp' | 'gif' | 'svg' | 'tiff' | 'heic' | 'unknown';

export interface CarrierInventory {
  format: CarrierFormat;
  carriers: ContainerCarrier[];
  note?: string;
}

function formatBytes(size: number): string {
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

function ascii(bytes: Uint8Array, start: number, length: number): string {
  let value = '';
  for (let index = 0; index < length && start + index < bytes.length; index += 1) {
    value += String.fromCharCode(bytes[start + index]);
  }
  return value;
}

function u16be(bytes: Uint8Array, offset: number): number {
  return (bytes[offset] << 8) | bytes[offset + 1];
}

function u16le(bytes: Uint8Array, offset: number): number {
  return bytes[offset] | (bytes[offset + 1] << 8);
}

function u32be(bytes: Uint8Array, offset: number): number {
  return (
    (bytes[offset] * 0x1000000) +
    (bytes[offset + 1] << 16) +
    (bytes[offset + 2] << 8) +
    bytes[offset + 3]
  );
}

function u32le(bytes: Uint8Array, offset: number): number {
  return (
    bytes[offset] +
    (bytes[offset + 1] << 8) +
    (bytes[offset + 2] << 16) +
    (bytes[offset + 3] * 0x1000000)
  );
}

function hasPrefix(bytes: Uint8Array, offset: number, value: string): boolean {
  if (offset + value.length > bytes.length) return false;
  for (let index = 0; index < value.length; index += 1) {
    if (bytes[offset + index] !== value.charCodeAt(index)) return false;
  }
  return true;
}

export function detectCarrierFormat(bytes: Uint8Array): CarrierFormat {
  if (bytes.length >= 8 && bytes[0] === 0x89 && hasPrefix(bytes, 1, 'PNG')) return 'png';
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpeg';
  if (bytes.length >= 12 && hasPrefix(bytes, 0, 'RIFF') && hasPrefix(bytes, 8, 'WEBP')) return 'webp';
  if (bytes.length >= 6 && (hasPrefix(bytes, 0, 'GIF87a') || hasPrefix(bytes, 0, 'GIF89a'))) return 'gif';
  if (bytes.length >= 4 && ((bytes[0] === 0x49 && bytes[1] === 0x49) || (bytes[0] === 0x4d && bytes[1] === 0x4d)) && (bytes[2] === 0x2a || bytes[2] === 0x2b)) return 'tiff';
  if (bytes.length >= 12 && hasPrefix(bytes, 4, 'ftyp')) {
    const brand = ascii(bytes, 8, 4).toLowerCase();
    if (['heic', 'heix', 'hevc', 'hevx', 'mif1', 'msf1'].includes(brand)) return 'heic';
  }
  const head = ascii(bytes, 0, Math.min(bytes.length, 256)).trimStart().toLowerCase();
  if (head.startsWith('<?xml') || head.startsWith('<svg') || head.includes('<svg')) return 'svg';
  return 'unknown';
}

function pngCarriers(bytes: Uint8Array): ContainerCarrier[] {
  const carriers: ContainerCarrier[] = [];
  let offset = 8;
  while (offset + 12 <= bytes.length) {
    const length = u32be(bytes, offset);
    if (length < 0 || offset + 12 + length > bytes.length) break;
    const type = ascii(bytes, offset + 4, 4);
    const dataStart = offset + 8;
    const size = length + 12;
    const text = ascii(bytes, dataStart, Math.min(length, 128));
    const base = { offset, size };

    if (type === 'tEXt' || type === 'zTXt') {
      carriers.push({ ...base, id: `png-${type}-${offset}`, label: `PNG ${type} text`, category: 'text', detail: text.split('\0')[0] });
    } else if (type === 'iTXt') {
      const category = /xml:com\.adobe\.xmp/i.test(text) ? 'xmp' : 'text';
      carriers.push({ ...base, id: `png-${type}-${offset}`, label: `PNG iTXt ${category === 'xmp' ? 'XMP' : 'text'}`, category, detail: text.split('\0')[0] });
    } else if (type === 'eXIf') {
      carriers.push({ ...base, id: `png-${type}-${offset}`, label: 'PNG eXIf', category: 'exif' });
    } else if (type === 'iCCP') {
      carriers.push({ ...base, id: `png-${type}-${offset}`, label: 'PNG iCCP color profile', category: 'icc', detail: text.split('\0')[0] });
    } else if (type === 'caBX') {
      carriers.push({ ...base, id: `png-${type}-${offset}`, label: 'PNG caBX (C2PA/JUMBF)', category: 'c2pa' });
    } else if (type === 'tIME') {
      carriers.push({ ...base, id: `png-${type}-${offset}`, label: 'PNG tIME', category: 'timestamp' });
    }

    offset += size;
  }
  return carriers;
}

function jpegCarriers(bytes: Uint8Array): ContainerCarrier[] {
  const carriers: ContainerCarrier[] = [];
  let offset = 2;
  while (offset + 4 <= bytes.length) {
    if (bytes[offset] !== 0xff) break;
    let marker = bytes[offset + 1];
    while (marker === 0xff && offset + 2 < bytes.length) {
      offset += 1;
      marker = bytes[offset + 1];
    }
    if (marker === 0xd9 || marker === 0xda) break;
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      offset += 2;
      continue;
    }
    const length = u16be(bytes, offset + 2);
    if (length < 2 || offset + 2 + length > bytes.length) break;
    const dataStart = offset + 4;
    const size = length + 2;
    const payload = ascii(bytes, dataStart, Math.min(length - 2, 128));
    const base = { offset, size };

    if (marker === 0xe1 && payload.startsWith('Exif')) {
      carriers.push({ ...base, id: `jpeg-exif-${offset}`, label: 'JPEG APP1 Exif', category: 'exif' });
    } else if (marker === 0xe1 && /xap\/1\.0|adobe:ns:meta/i.test(payload)) {
      carriers.push({ ...base, id: `jpeg-xmp-${offset}`, label: 'JPEG APP1 XMP', category: 'xmp' });
    } else if (marker === 0xeb && /c2pa|jumbf/i.test(payload)) {
      carriers.push({ ...base, id: `jpeg-c2pa-${offset}`, label: 'JPEG APP11 C2PA/JUMBF', category: 'c2pa' });
    } else if (marker === 0xed && /photoshop|iptc/i.test(payload)) {
      carriers.push({ ...base, id: `jpeg-iptc-${offset}`, label: 'JPEG APP13 IPTC/Photoshop', category: 'iptc' });
    } else if (marker === 0xe2 && payload.includes('ICC_PROFILE')) {
      carriers.push({ ...base, id: `jpeg-icc-${offset}`, label: 'JPEG APP2 ICC profile', category: 'icc' });
    } else if (marker === 0xfe) {
      carriers.push({ ...base, id: `jpeg-comment-${offset}`, label: 'JPEG comment', category: 'comment', detail: payload });
    } else if (marker >= 0xe0 && marker <= 0xef) {
      carriers.push({ ...base, id: `jpeg-app${marker - 0xe0}-${offset}`, label: `JPEG APP${marker - 0xe0}`, category: 'other' });
    }

    offset += size;
  }
  return carriers;
}

function webpCarriers(bytes: Uint8Array): ContainerCarrier[] {
  const carriers: ContainerCarrier[] = [];
  let offset = 12;
  while (offset + 8 <= bytes.length) {
    const type = ascii(bytes, offset, 4);
    const size = u32le(bytes, offset + 4);
    if (offset + 8 + size > bytes.length) break;
    const base = { offset, size: size + 8 };
    if (type === 'EXIF') {
      carriers.push({ ...base, id: `webp-exif-${offset}`, label: 'WebP EXIF', category: 'exif' });
    } else if (type === 'XMP ') {
      carriers.push({ ...base, id: `webp-xmp-${offset}`, label: 'WebP XMP', category: 'xmp' });
    } else if (type === 'ICCP') {
      carriers.push({ ...base, id: `webp-icc-${offset}`, label: 'WebP ICC profile', category: 'icc' });
    } else if (type === 'C2PA') {
      carriers.push({ ...base, id: `webp-c2pa-${offset}`, label: 'WebP C2PA', category: 'c2pa' });
    }
    offset += 8 + size + (size % 2);
  }
  return carriers;
}

function gifCarriers(bytes: Uint8Array): ContainerCarrier[] {
  const carriers: ContainerCarrier[] = [];
  let offset = 13;
  if (bytes.length > 10) {
    const packed = bytes[10];
    if (packed & 0x80) offset += 3 * (1 << ((packed & 0x07) + 1));
  }

  function skipSubBlocks(start: number): number {
    let cursor = start;
    while (cursor < bytes.length) {
      const length = bytes[cursor];
      cursor += 1;
      if (length === 0) return cursor;
      cursor += length;
    }
    return cursor;
  }

  while (offset < bytes.length) {
    const introducer = bytes[offset];
    if (introducer === 0x3b) break;
    if (introducer === 0x21) {
      const label = bytes[offset + 1];
      const start = offset;
      const next = skipSubBlocks(offset + 2);
      const size = next - start;
      if (label === 0xfe) {
        carriers.push({ offset: start, size, id: `gif-comment-${start}`, label: 'GIF comment', category: 'comment' });
      } else if (label === 0xff) {
        carriers.push({ offset: start, size, id: `gif-app-${start}`, label: 'GIF application extension', category: 'other' });
      }
      offset = next;
    } else if (introducer === 0x2c) {
      if (offset + 10 > bytes.length) break;
      const packed = bytes[offset + 9];
      offset += 10;
      if (packed & 0x80) offset += 3 * (1 << ((packed & 0x07) + 1));
      offset = skipSubBlocks(offset);
    } else {
      break;
    }
  }
  return carriers;
}

function svgCarriers(bytes: Uint8Array): ContainerCarrier[] {
  const text = new TextDecoder().decode(bytes);
  const carriers: ContainerCarrier[] = [];
  const patterns: Array<[RegExp, string, CarrierCategory]> = [
    [/<metadata\b[^>]*>[\s\S]*?<\/metadata>/gi, 'SVG <metadata>', 'metadata'],
    [/<!--[\s\S]*?-->/g, 'SVG comment', 'comment'],
    [/<script\b[^>]*>[\s\S]*?<\/script>/gi, 'SVG <script>', 'script'],
    [/\bc2pa:[a-z-]+/gi, 'SVG C2PA metadata', 'c2pa'],
    [/\son[a-z]+\s*=/gi, 'SVG event handler', 'script'],
  ];
  const seen = new Set<number>();
  for (const [pattern, label, category] of patterns) {
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(text)) !== null) {
      if (seen.has(match.index)) continue;
      seen.add(match.index);
      carriers.push({
        offset: match.index,
        size: match[0].length,
        id: `svg-${category}-${match.index}`,
        label,
        category,
        detail: category === 'comment' || category === 'metadata' ? match[0].slice(0, 120).replace(/\s+/g, ' ') : undefined,
      });
    }
  }
  return carriers;
}

export function inspectContainerCarriers(bytes: Uint8Array): CarrierInventory {
  const format = detectCarrierFormat(bytes);
  if (format === 'png') return { format, carriers: pngCarriers(bytes) };
  if (format === 'jpeg') return { format, carriers: jpegCarriers(bytes) };
  if (format === 'webp') return { format, carriers: webpCarriers(bytes) };
  if (format === 'gif') return { format, carriers: gifCarriers(bytes) };
  if (format === 'svg') return { format, carriers: svgCarriers(bytes) };
  if (format === 'tiff' || format === 'heic') {
    return {
      format,
      carriers: [],
      note: `${format.toUpperCase()} carrier-level offsets are not parsed in the browser yet. The metadata re-scan still uses the format parser.`,
    };
  }
  return { format, carriers: [], note: 'No known container carrier structure was recognized.' };
}

export function carrierSizeLabel(carrier: ContainerCarrier): string {
  return formatBytes(carrier.size);
}
