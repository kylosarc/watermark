/**
 * Deterministic text provenance and character-steganography inspection.
 *
 * Covers the framing defined by C2PA 2.3/2.4 Appendix A.7/A.8/A.9, VSRMark
 * (`VSR1` + CRC32), and Unicode Tag payloads. These are container/character
 * layers, not statistical token watermarks. Nothing here claims to detect a
 * vendor's private token-sampling watermark.
 */

export type TextProvenanceKind =
  | 'c2pa-a8'
  | 'c2pa-a9'
  | 'c2pa-a7'
  | 'vsrmark'
  | 'unicode-tags';

export interface TextProvenanceRange {
  start: number;
  end: number;
}

export interface TextProvenanceFinding {
  kind: TextProvenanceKind;
  label: string;
  offset: number;
  length: number;
  line: number;
  detail: string;
  payload?: string;
  payloadBytes?: number;
  payloadBase64?: string;
  payloadPreview?: string;
  strippable: boolean;
  ranges: TextProvenanceRange[];
  warning?: string;
}

export interface TextProvenanceReport {
  findings: TextProvenanceFinding[];
  hasSignals: boolean;
  strippableCount: number;
  note: string;
}

export interface TextProvenanceStripResult {
  text: string;
  removedFindings: number;
  removedRanges: number;
}

const VS_BASE_LOW = 0xfe00;
const VS_BASE_HIGH = 0xe0100;

function formatCodePoint(codePoint: number): string {
  return `U+${codePoint.toString(16).toUpperCase().padStart(codePoint > 0xffff ? 5 : 4, '0')}`;
}

function lineAt(text: string, offset: number): number {
  let line = 1;
  for (let index = 0; index < offset && index < text.length; index += 1) {
    if (text[index] === '\n') line += 1;
  }
  return line;
}

function previousCodePoint(text: string, index: number): { codePoint: number; start: number } | undefined {
  if (index <= 0) return undefined;
  let start = index - 1;
  const low = text.charCodeAt(start);
  if (low >= 0xdc00 && low <= 0xdfff && start > 0) start -= 1;
  const codePoint = text.codePointAt(start);
  return codePoint === undefined ? undefined : { codePoint, start };
}

function vsToByte(codePoint: number): number | undefined {
  if (codePoint >= 0xfe00 && codePoint <= 0xfe0f) return codePoint - VS_BASE_LOW;
  if (codePoint >= 0xe0100 && codePoint <= 0xe01ef) return codePoint - VS_BASE_HIGH + 16;
  return undefined;
}

function readU16be(bytes: number[], offset: number): number {
  return (bytes[offset] << 8) | bytes[offset + 1];
}

function readU32be(bytes: number[], offset: number): number {
  return (
    (bytes[offset] * 0x1000000) +
    (bytes[offset + 1] << 16) +
    (bytes[offset + 2] << 8) +
    bytes[offset + 3]
  );
}

function bytesToBase64(bytes: number[]): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  try {
    return btoa(binary);
  } catch {
    return '';
  }
}

function base64ToBytes(value: string): number[] | null {
  try {
    const binary = atob(value.replace(/\s+/g, ''));
    return [...binary].map((char) => char.charCodeAt(0));
  } catch {
    return null;
  }
}

function isPrintablePayload(value: string): boolean {
  return value.length > 0 && /^[\x20-\x7e\n\r\t]+$/.test(value);
}

function codeFenceRanges(text: string): TextProvenanceRange[] {
  const ranges: TextProvenanceRange[] = [];
  let open = -1;
  let cursor = 0;
  while (cursor <= text.length) {
    const lineEnd = text.indexOf('\n', cursor);
    const end = lineEnd === -1 ? text.length : lineEnd;
    const line = text.slice(cursor, end).trimStart();
    if (line.startsWith('```') || line.startsWith('~~~')) {
      if (open === -1) open = cursor;
      else {
        ranges.push({ start: open, end });
        open = -1;
      }
    }
    if (lineEnd === -1) break;
    cursor = lineEnd + 1;
  }
  if (open !== -1) ranges.push({ start: open, end: text.length });
  return ranges;
}

function inRanges(offset: number, ranges: TextProvenanceRange[]): boolean {
  return ranges.some((range) => offset >= range.start && offset < range.end);
}

function decodeA8(text: string): TextProvenanceFinding | null {
  let end = text.length;
  let start = end;
  while (start > 0) {
    const previous = previousCodePoint(text, start);
    if (!previous || vsToByte(previous.codePoint) === undefined) break;
    start = previous.start;
  }
  if (start === end) return null;
  const sentinel = previousCodePoint(text, start);
  if (!sentinel || sentinel.codePoint !== 0xfeff) return null;

  const bytes: number[] = [];
  for (let index = start; index < end; ) {
    const codePoint = text.codePointAt(index)!;
    const width = codePoint > 0xffff ? 2 : 1;
    const byte = vsToByte(codePoint);
    if (byte === undefined) return null;
    bytes.push(byte);
    index += width;
  }
  if (bytes.length < 13) return null;
  const magic = String.fromCharCode(...bytes.slice(0, 8));
  if (magic !== 'C2PATXT\0') return null;
  const manifestLength = readU32be(bytes, 9);
  if (manifestLength <= 0 || 13 + manifestLength > bytes.length) return null;
  const manifest = bytes.slice(13, 13 + manifestLength);
  const base64 = bytesToBase64(manifest);

  return {
    kind: 'c2pa-a8',
    label: 'C2PA Appendix A.8 text wrapper',
    offset: sentinel.start,
    length: end - sentinel.start,
    line: lineAt(text, sentinel.start),
    detail: `C2PATXT variation-selector frame; version ${bytes[8]}; manifest ${manifestLength} bytes`,
    payloadBytes: manifestLength,
    payloadBase64: base64,
    payloadPreview: base64.slice(0, 96),
    strippable: true,
    ranges: [{ start: sentinel.start, end }],
    warning: 'The wrapper was recognized by its framing. Its signature and claims were not verified here.',
  };
}

function decodeA9(text: string): TextProvenanceFinding[] {
  const findings: TextProvenanceFinding[] = [];
  const fences = codeFenceRanges(text);
  const blockRe = /-----BEGIN C2PA MANIFEST-----[\s\S]*?-----END C2PA MANIFEST-----/g;
  let match: RegExpExecArray | null;
  while ((match = blockRe.exec(text)) !== null) {
    if (inRanges(match.index, fences)) continue;
    const body = match[0]
      .replace(/^-----BEGIN C2PA MANIFEST-----/m, '')
      .replace(/-----END C2PA MANIFEST-----$/m, '');
    const dataUri = body.match(/data:application\/c2pa;base64,([A-Za-z0-9+/=\s]+)/i);
    const raw = dataUri ? dataUri[1] : body.match(/^\s*([A-Za-z0-9+/=\s]{40,})\s*$/m)?.[1];
    const bytes = raw ? base64ToBytes(raw) : null;
    const payloadBytes = bytes?.length ?? 0;
    const hasJumbf = bytes ? String.fromCharCode(...bytes.slice(4, 8)) === 'jumb' : false;

    const before = text.slice(Math.max(0, match.index - 12), match.index);
    const after = text.slice(match.index + match[0].length, match.index + match[0].length + 12);
    const commentWrapped = /<!--\s*$/.test(before) && /^\s*-->/.test(after);
    const start = commentWrapped
      ? match.index - (before.length - before.lastIndexOf('<!--'))
      : match.index;
    const end = commentWrapped
      ? match.index + match[0].length + after.indexOf('-->') + 3
      : match.index + match[0].length;

    findings.push({
      kind: 'c2pa-a9',
      label: 'C2PA Appendix A.9 ASCII-armored manifest',
      offset: match.index,
      length: end - start,
      line: lineAt(text, match.index),
      detail: payloadBytes > 0
        ? `ASCII armor with ${payloadBytes}-byte payload${hasJumbf ? ' (JUMBF recognized)' : ' (JUMBF not recognized)'}`
        : 'ASCII armor with an external or unreadable manifest reference',
      payloadBytes: payloadBytes || undefined,
      payloadBase64: bytes ? bytesToBase64(bytes) : undefined,
      payloadPreview: bytes ? bytesToBase64(bytes).slice(0, 96) : undefined,
      strippable: true,
      ranges: [{ start, end }],
      warning: payloadBytes > 0 && !hasJumbf
        ? 'The block framing was recognized, but the payload is not a recognizable JUMBF superbox.'
        : 'The wrapper was removed as text framing; no signature verification was performed.',
    });
  }
  return findings;
}

function decodeA7(text: string): TextProvenanceFinding[] {
  const findings: TextProvenanceFinding[] = [];
  const fences = codeFenceRanges(text);

  const scriptRe = /<script\b[^>]*\btype\s*=\s*["']application\/c2pa["'][^>]*>([\s\S]*?)<\/script\s*>/gi;
  let match: RegExpExecArray | null;
  while ((match = scriptRe.exec(text)) !== null) {
    if (inRanges(match.index, fences)) continue;
    const inline = match[1].trim();
    const dataUri = inline.match(/data:application\/c2pa;base64,([A-Za-z0-9+/=\s]+)/i);
    const bytes = dataUri ? base64ToBytes(dataUri[1]) : base64ToBytes(inline);
    findings.push({
      kind: 'c2pa-a7',
      label: 'C2PA Appendix A.7 HTML wrapper',
      offset: match.index,
      length: match[0].length,
      line: lineAt(text, match.index),
      detail: bytes?.length
        ? `Inline application/c2pa script with ${bytes.length}-byte payload`
        : 'Inline application/c2pa script',
      payloadBytes: bytes?.length,
      payloadBase64: bytes ? bytesToBase64(bytes) : undefined,
      payloadPreview: bytes ? bytesToBase64(bytes).slice(0, 96) : undefined,
      strippable: true,
      ranges: [{ start: match.index, end: match.index + match[0].length }],
      warning: 'The wrapper was recognized by its HTML framing; no signature verification was performed.',
    });
  }

  const linkRe = /<link\b[^>]*\brel\s*=\s*["']c2pa-manifest["'][^>]*>/gi;
  while ((match = linkRe.exec(text)) !== null) {
    if (inRanges(match.index, fences)) continue;
    const href = /\bhref\s*=\s*["']([^"']+)["']/i.exec(match[0])?.[1];
    findings.push({
      kind: 'c2pa-a7',
      label: 'C2PA Appendix A.7 HTML link',
      offset: match.index,
      length: match[0].length,
      line: lineAt(text, match.index),
      detail: href ? `External C2PA manifest reference: ${href}` : 'C2PA manifest link element',
      strippable: true,
      ranges: [{ start: match.index, end: match.index + match[0].length }],
      warning: 'The link was not fetched. Only the HTML element was inspected.',
    });
  }
  return findings;
}

export function crc32(bytes: number[]): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function decodeVsrMark(text: string): TextProvenanceFinding | null {
  const positions: { index: number; width: number; byte: number }[] = [];
  const bytes: number[] = [];
  for (let index = 0; index < text.length; ) {
    const codePoint = text.codePointAt(index)!;
    const width = codePoint > 0xffff ? 2 : 1;
    const byte = vsToByte(codePoint);
    if (byte !== undefined) {
      positions.push({ index, width, byte });
      bytes.push(byte);
    }
    index += width;
  }
  if (bytes.length < 11) return null;

  for (let start = 0; start <= bytes.length - 11; start += 1) {
    if (String.fromCharCode(...bytes.slice(start, start + 4)) !== 'VSR1') continue;
    const version = bytes[start + 4];
    const length = readU16be(bytes, start + 5);
    const payloadStart = start + 7;
    const crcOffset = payloadStart + length;
    if (crcOffset + 4 > bytes.length) continue;
    const payload = bytes.slice(payloadStart, payloadStart + length);
    const expected = readU32be(bytes, crcOffset);
    const actual = crc32(bytes.slice(start, payloadStart + length));
    if (expected !== actual) continue;
    let decoded = '';
    try {
      decoded = new TextDecoder('utf-8', { fatal: true }).decode(new Uint8Array(payload));
    } catch {
      continue;
    }
    if (!isPrintablePayload(decoded)) continue;
    const framePositions = positions.slice(start, crcOffset + 4);
    if (framePositions.length === 0) continue;
    return {
      kind: 'vsrmark',
      label: 'VSRMark variation-selector payload',
      offset: framePositions[0].index,
      length: framePositions[framePositions.length - 1].index + framePositions[framePositions.length - 1].width - framePositions[0].index,
      line: lineAt(text, framePositions[0].index),
      detail: `VSR1 frame; version ${version}; ${length}-byte payload; CRC32 verified`,
      payload: decoded,
      payloadBytes: length,
      strippable: true,
      ranges: framePositions.map((position) => ({ start: position.index, end: position.index + position.width })),
      warning: 'A valid CRC proves framing, not provider attribution. Legitimate emoji selectors outside the frame were not removed.',
    };
  }
  return null;
}

function decodeUnicodeTags(text: string): TextProvenanceFinding[] {
  const findings: TextProvenanceFinding[] = [];
  const tagRe = /[\u{E0020}-\u{E007E}]/gu;
  let match: RegExpExecArray | null;
  const runs: { start: number; end: number; chars: number[] }[] = [];
  while ((match = tagRe.exec(text)) !== null) {
    const index = match.index;
    const previous = runs[runs.length - 1];
    if (previous && previous.end === index) {
      previous.end = index + 2;
      previous.chars.push(match[0].codePointAt(0)! - 0xe0000);
    } else {
      runs.push({ start: index, end: index + 2, chars: [match[0].codePointAt(0)! - 0xe0000] });
    }
  }

  for (const run of runs) {
    const before = previousCodePoint(text, run.start);
    if (before?.codePoint === 0x1f3f4) continue; // complete subdivision flag tags
    const decoded = String.fromCharCode(...run.chars);
    if (!isPrintablePayload(decoded) || decoded.trim().length < 3) continue;
    const start = before?.codePoint === 0xe0001 ? before.start : run.start;
    const after = text.codePointAt(run.end);
    const end = after === 0xe007f ? run.end + 2 : run.end;
    findings.push({
      kind: 'unicode-tags',
      label: 'Unicode Tag payload',
      offset: start,
      length: end - start,
      line: lineAt(text, start),
      detail: `Decoded tag payload (${decoded.length} characters)`,
      payload: decoded,
      payloadBytes: decoded.length,
      strippable: true,
      ranges: [{ start, end }],
      warning: 'Tag characters are a covert text channel. The decoded value is not proof of authorship or provider.',
    });
  }
  return findings;
}

export function analyzeTextProvenance(text: string): TextProvenanceReport {
  const findings: TextProvenanceFinding[] = [];
  const a8 = decodeA8(text);
  if (a8) findings.push(a8);
  findings.push(...decodeA9(text));
  findings.push(...decodeA7(text));
  const vsr = decodeVsrMark(text);
  if (vsr) findings.push(vsr);
  findings.push(...decodeUnicodeTags(text));
  findings.sort((a, b) => a.offset - b.offset || a.kind.localeCompare(b.kind));

  return {
    findings,
    hasSignals: findings.length > 0,
    strippableCount: findings.filter((finding) => finding.strippable).length,
    note: 'Deterministic text framing and character-steganography inspection only. Statistical token watermarks and vendor private detectors are outside this report.',
  };
}

export function stripTextProvenance(
  text: string,
  findings?: TextProvenanceFinding[],
  kinds?: TextProvenanceKind[],
): TextProvenanceStripResult {
  const selected = (findings ?? analyzeTextProvenance(text).findings)
    .filter((finding) => finding.strippable && (!kinds || kinds.includes(finding.kind)));
  const ranges = selected
    .flatMap((finding) => finding.ranges)
    .sort((a, b) => a.start - b.start || b.end - a.end);
  if (ranges.length === 0) return { text, removedFindings: 0, removedRanges: 0 };

  const merged: TextProvenanceRange[] = [];
  for (const range of ranges) {
    const previous = merged[merged.length - 1];
    if (previous && range.start <= previous.end) {
      previous.end = Math.max(previous.end, range.end);
    } else {
      merged.push({ ...range });
    }
  }

  let output = '';
  let cursor = 0;
  for (const range of merged) {
    if (range.start > cursor) output += text.slice(cursor, range.start);
    cursor = Math.max(cursor, range.end);
  }
  output += text.slice(cursor);
  return { text: output, removedFindings: selected.length, removedRanges: merged.length };
}

export const TEXT_PROVENANCE_KIND_LABELS: Record<TextProvenanceKind, string> = {
  'c2pa-a8': 'C2PA A.8',
  'c2pa-a9': 'C2PA A.9',
  'c2pa-a7': 'C2PA A.7',
  vsrmark: 'VSRMark',
  'unicode-tags': 'Unicode Tags',
};

export { formatCodePoint as textProvenanceCodePoint };
