/**
 * Lossless image sanitization with an independent re-scan.
 *
 * This uses picscrub (MIT) to remove container metadata/C2PA carriers without
 * touching pixels, then re-opens the cleaned bytes to report what remains. It
 * cannot remove pixel or soft-bound watermarks, and it does not claim to.
 */
import {
  detectFormat,
  getMetadataTypes,
  getMimeType,
  inspectProvenance,
  isFormatSupported,
  removeMetadata,
  type ProvenanceReport,
  type RemoveOptions,
  type SupportedFormat,
} from 'picscrub';
import { sha256Hex } from './file';
import { verifyFile } from './c2pa';
import { inspectContainerCarriers, type CarrierInventory } from './containerCarriers';
import type { VerificationResult } from './types';

/** Browser-side ceiling for lossless image rewriting. */
export const MAX_SANITIZE_BYTES = 64 * 1024 * 1024;

export function canSanitizeSize(size: number): boolean {
  return size > 0 && size <= MAX_SANITIZE_BYTES;
}

export interface ImageSanitizeOptions extends RemoveOptions {
  preserveOrientation?: boolean;
  preserveColorProfile?: boolean;
  preserveCopyright?: boolean;
  preserveContentCredentials?: boolean;
}

export interface ImageBytesSanitizeResult {
  format: SupportedFormat;
  outputFormat: SupportedFormat;
  mimeType: string;
  originalSize: number;
  cleanedSize: number;
  bytesRemoved: number;
  beforeSha256: string;
  afterSha256: string;
  removedMetadata: string[];
  beforeMetadataTypes: string[];
  afterMetadataTypes: string[];
  beforeProvenance: ProvenanceReport;
  afterProvenance: ProvenanceReport;
  beforeCarriers: CarrierInventory;
  afterCarriers: CarrierInventory;
  warnings: string[];
  /** Cleaned bytes; used by the File wrapper and available to tests. */
  cleanedBytes: Uint8Array;
}

export interface ImageFileSanitizeResult extends Omit<ImageBytesSanitizeResult, 'cleanedBytes'> {
  fileName: string;
  cleanedFile: File;
  beforeVerification: VerificationResult | null;
  afterVerification: VerificationResult | null;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

const EMPTY_PROVENANCE: ProvenanceReport = {
  contentCredentials: false,
  generatorHints: [],
  aiGenerated: false,
};

const FORMAT_EXTENSIONS: Partial<Record<SupportedFormat, string>> = {
  jpeg: 'jpg',
  png: 'png',
  webp: 'webp',
  gif: 'gif',
  svg: 'svg',
  tiff: 'tif',
  heic: 'heic',
  dng: 'dng',
  raw: 'jpg',
};

function safeMetadataTypes(bytes: Uint8Array): string[] {
  try {
    return getMetadataTypes(bytes);
  } catch {
    return [];
  }
}

function safeProvenance(bytes: Uint8Array): ProvenanceReport {
  try {
    return inspectProvenance(bytes);
  } catch {
    return EMPTY_PROVENANCE;
  }
}

function detectC2pa(metadataTypes: string[]): boolean {
  return metadataTypes.some((type) => /c2pa|content credential/i.test(type));
}

function cleanFileName(name: string, format: SupportedFormat): string {
  const base = name.replace(/\.[^.]+$/, '') || 'image';
  const extension = FORMAT_EXTENSIONS[format] ?? 'img';
  return `${base}-clean.${extension}`;
}

/** Sanitize raw image bytes and return a re-scanned report. */
export async function sanitizeImageBytes(
  bytes: Uint8Array,
  options: ImageSanitizeOptions = {},
): Promise<ImageBytesSanitizeResult> {
  if (!canSanitizeSize(bytes.byteLength)) {
    throw new Error(`Images larger than ${Math.round(MAX_SANITIZE_BYTES / (1024 * 1024))} MB are not rewritten in the browser.`);
  }

  const format = detectFormat(bytes);
  if (format === 'unknown' || !isFormatSupported(format)) {
    throw new Error('This image format is not supported for lossless metadata removal.');
  }

  const beforeCarriers = inspectContainerCarriers(bytes);
  const beforeMetadataTypes = safeMetadataTypes(bytes);
  const beforeProvenance = safeProvenance(bytes);
  const beforeSha256 = await sha256Hex(new Blob([toArrayBuffer(bytes)]));

  const result = await removeMetadata(bytes, options);
  const outputFormat = result.outputFormat ?? result.format;
  const afterCarriers = inspectContainerCarriers(result.data);
  const afterMetadataTypes = safeMetadataTypes(result.data);
  const afterProvenance = safeProvenance(result.data);
  const afterSha256 = await sha256Hex(new Blob([toArrayBuffer(result.data)]));
  const warnings: string[] = [];

  if (result.removedMetadata.length === 0) {
    warnings.push('No metadata carriers were reported removed. The file may already be clean, or the carrier is inside a format this pass does not rewrite.');
  }
  if (afterMetadataTypes.length > 0) {
    warnings.push(`Residual metadata reported after cleaning: ${afterMetadataTypes.join(', ')}.`);
  }
  if (afterCarriers.carriers.length > 0) {
    warnings.push(`Residual container carriers: ${afterCarriers.carriers.map((carrier) => carrier.label).join(', ')}.`);
  }
  if (!options.preserveContentCredentials && detectC2pa(afterMetadataTypes)) {
    warnings.push('A C2PA carrier is still present after cleaning. Do not treat this copy as credential-free.');
  }
  if (options.preserveContentCredentials) {
    warnings.push('C2PA was preserved by request. Removing other metadata can invalidate the manifest hash binding, so the preserved manifest may no longer validate.');
  }
  warnings.push('This lossless pass removes container metadata. It does not remove pixel watermarks, soft bindings, or statistical text watermarks.');

  return {
    format,
    outputFormat,
    mimeType: getMimeType(outputFormat),
    originalSize: result.originalSize,
    cleanedSize: result.cleanedSize,
    bytesRemoved: Math.max(0, result.originalSize - result.cleanedSize),
    beforeSha256,
    afterSha256,
    removedMetadata: result.removedMetadata,
    beforeMetadataTypes,
    afterMetadataTypes,
    beforeProvenance,
    afterProvenance,
    beforeCarriers,
    afterCarriers,
    warnings,
    cleanedBytes: result.data,
  };
}

/** Sanitize a File, then verify both the original and cleaned copies. */
export async function sanitizeImageFile(
  file: File,
  options: ImageSanitizeOptions = {},
): Promise<ImageFileSanitizeResult> {
  if (!canSanitizeSize(file.size)) {
    throw new Error(`Images larger than ${Math.round(MAX_SANITIZE_BYTES / (1024 * 1024))} MB are not rewritten in the browser.`);
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  const byteResult = await sanitizeImageBytes(bytes, options);
  const { cleanedBytes, ...report } = byteResult;
  const cleanedFile = new File(
    [toArrayBuffer(cleanedBytes)],
    cleanFileName(file.name, byteResult.outputFormat),
    { type: byteResult.mimeType },
  );

  let beforeVerification: VerificationResult | null = null;
  let afterVerification: VerificationResult | null = null;
  try {
    beforeVerification = await verifyFile(file);
  } catch {
    // The sanitizer still has deterministic metadata results to show.
  }
  try {
    afterVerification = await verifyFile(cleanedFile);
  } catch {
    // A cleaned copy with no C2PA manifest is the expected result.
  }

  return {
    ...report,
    fileName: file.name,
    cleanedFile,
    beforeVerification,
    afterVerification,
  };
}
