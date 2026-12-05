#!/usr/bin/env node
/**
 * Local provenance scan for files and folders.
 *
 * Checks image metadata/C2PA carriers with picscrub, plus text-level frontmatter,
 * HTML meta and hidden-Unicode carriers. It is intentionally conservative about
 * camera EXIF: generic image metadata is reported only when it names C2PA,
 * Content Credentials, or AI-generation provenance.
 *
 * Exit 1 on findings (pre-commit friendly); --warn exits 0.
 */
import fs from 'node:fs';
import path from 'node:path';
import { detectFormat, getMetadataTypes, inspectProvenance } from 'picscrub';

const TEXT_EXT = new Set([
  '.md', '.markdown', '.mdx', '.txt', '.html', '.htm', '.xhtml', '.json',
  '.jsonld', '.yaml', '.yml', '.xml', '.svg', '.ts', '.tsx', '.js', '.jsx',
  '.css', '.csv', '.log', '.ini', '.cfg',
]);
const SKIP_DIRS = new Set(['.git', 'node_modules', 'dist', 'build', 'coverage', '.tmp', '.vitest']);
const MAX_BYTES = 64 * 1024 * 1024;

const PROVENANCE_KEYS = new Set([
  'generator', 'generated_by', 'generatedby', 'generated-with', 'generated_with',
  'created_with', 'createdwith', 'created-with', 'made_with', 'madewith',
  'made-with', 'written_by', 'writtenby', 'written-by', 'produced_by',
  'producedby', 'produced-by', 'authored_by', 'authoredby', 'authored-by',
  'creator', 'producer', 'software', 'tool', 'engine', 'model', 'llm', 'ai',
  'ai_generated', 'ai-generated', 'aigc', 'claude', 'anthropic', 'openai',
  'gemini', 'synthid', 'c2pa', 'content_credentials', 'contentcredentials',
  'content-credentials', 'provenance', 'digital_source_type',
  'digitalsourcetype', 'digital-source-type', 'contentauth',
]);
const VALUE_MARKERS = /\bc2pa\b|content[-_ ]?credentials?|contentauth|\bcai:|\bsynthid\b|\baigc\b|digital[-_ ]?source[-_ ]?type|(?:trained|composite)?algorithmic[-_ ]?media|(?:generated|created|made|written|produced|authored)\s+(?:with|by|using)\b/i;

function walk(entry) {
  const full = path.resolve(entry);
  if (!fs.existsSync(full)) return [];
  const stat = fs.statSync(full);
  if (stat.isFile()) return [full];
  return fs.readdirSync(full, { withFileTypes: true }).flatMap((item) => {
    if (item.isDirectory() && SKIP_DIRS.has(item.name)) return [];
    return walk(path.join(full, item.name));
  });
}

function lineAt(text, offset) {
  let line = 1;
  for (let index = 0; index < offset && index < text.length; index += 1) {
    if (text[index] === '\n') line += 1;
  }
  return line;
}

function scanText(text, fileName) {
  const findings = [];
  const name = fileName.toLowerCase();
  const isMarkdown = /\.(md|markdown|mdx)$/.test(name) || /^---\s*\n/.test(text);
  const isHtml = /\.(html?|xhtml)$/.test(name) || /^\s*<!doctype html|^\s*<html/i.test(text);

  if (isMarkdown) {
    const match = /^(?:\uFEFF)?---[ \t]*\r?\n([\s\S]*?)\r?\n(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/.exec(text);
    if (match) {
      const keys = new Map();
      for (const line of match[1].split(/\r?\n/)) {
        const pair = /^([A-Za-z0-9_.-]+)\s*:\s*(.*)$/.exec(line);
        if (pair) keys.set(pair[1].toLowerCase(), pair[2].replace(/^["']|["']$/g, '').trim());
      }
      const agentShape = keys.has('name') && keys.has('description') && (keys.has('tools') || keys.has('allowed-tools'));
      let cursor = match.index + 4;
      for (const line of match[1].split(/\r?\n/)) {
        const pair = /^([A-Za-z0-9_.-]+)\s*:\s*(.*)$/.exec(line);
        if (pair) {
          const key = pair[1].toLowerCase();
          const value = pair[2].replace(/^["']|["']$/g, '').trim();
          const configKey = agentShape && (key === 'model' || key === 'tools' || key === 'allowed-tools');
          if ((PROVENANCE_KEYS.has(key) && !configKey) || VALUE_MARKERS.test(value)) {
            findings.push({ kind: 'frontmatter', line: lineAt(text, cursor), detail: `${key}: ${value}` });
          }
        }
        cursor += line.length + 1;
      }
    }
  }

  if (isHtml) {
    const metaRe = /<meta\b[^>]*>/gi;
    let match;
    while ((match = metaRe.exec(text)) !== null) {
      const nameMatch = /\b(?:name|property)\s*=\s*["']([^"']+)["']/i.exec(match[0]);
      const contentMatch = /\bcontent\s*=\s*["']([^"']*)["']/i.exec(match[0]);
      const key = (nameMatch?.[1] ?? '').toLowerCase();
      const value = contentMatch?.[1] ?? '';
      if (PROVENANCE_KEYS.has(key) || VALUE_MARKERS.test(value)) {
        findings.push({ kind: 'html-meta', line: lineAt(text, match.index), detail: `${key || 'meta'}: ${value}` });
      }
    }
  }

  // Hidden text carriers. Skip context glue to avoid flagging ordinary emoji.
  const hidden = [];
  for (let index = 0; index < text.length; ) {
    const cp = text.codePointAt(index);
    const width = cp > 0xffff ? 2 : 1;
    const prev = index > 0 ? text.codePointAt(index - 1) : undefined;
    const next = index + width < text.length ? text.codePointAt(index + width) : undefined;
    const emoji = (v) => v !== undefined && ((v >= 0x1f000 && v <= 0x1faff) || (v >= 0x2600 && v <= 0x27bf));
    const joinable = (v) => v !== undefined && ((v >= 0x0600 && v <= 0x08ff) || (v >= 0x0900 && v <= 0x0dff) || (v >= 0x1000 && v <= 0x109f) || (v >= 0x1780 && v <= 0x18af));
    const contextual = (cp === 0x200d && ((emoji(prev) && emoji(next)) || (joinable(prev) && joinable(prev) === joinable(next))))
      || (cp === 0x200c && joinable(prev) && joinable(prev) === joinable(next))
      || ((cp === 0xfe0e || cp === 0xfe0f) && emoji(prev));
    if (contextual) { index += width; continue; }
    if ((cp >= 0x200b && cp <= 0x200f) || cp === 0x2060 || cp === 0xfeff || (cp >= 0x202a && cp <= 0x202e) || (cp >= 0x2066 && cp <= 0x2069) || (cp >= 0xe0000 && cp <= 0xe007f) || (cp >= 0xe000 && cp <= 0xf8ff)) {
      hidden.push(`U+${cp.toString(16).toUpperCase()}`);
    }
    index += width;
  }
  if (hidden.length > 0) {
    findings.push({ kind: 'hidden-unicode', line: 1, detail: `${hidden.length} carrier(s): ${[...new Set(hidden)].slice(0, 8).join(', ')}` });
  }

  return findings;
}

function scanImage(bytes) {
  const format = detectFormat(bytes);
  if (format === 'unknown') return [];
  const metadataTypes = getMetadataTypes(bytes);
  const provenance = inspectProvenance(bytes);
  const findings = [];
  if (provenance.contentCredentials || metadataTypes.some((type) => /c2pa|content credential/i.test(type))) {
    findings.push({ kind: 'c2pa', line: 0, detail: metadataTypes.filter((type) => /c2pa|content credential/i.test(type)).join(', ') || 'C2PA carrier' });
  }
  if (provenance.aiGenerated || provenance.generatorHints.length > 0) {
    findings.push({ kind: 'ai-provenance', line: 0, detail: [provenance.digitalSourceType, provenance.creatorTool, ...provenance.generatorHints].filter(Boolean).join('; ') });
  }
  return findings;
}

function isProbablyText(buffer, fileName) {
  if (TEXT_EXT.has(path.extname(fileName).toLowerCase())) return true;
  const sample = buffer.subarray(0, 4096);
  if (sample.includes(0)) return false;
  let control = 0;
  for (const byte of sample) {
    if (byte < 9 || (byte > 13 && byte < 32)) control += 1;
  }
  return control / Math.max(1, sample.length) < 0.02;
}

function main() {
  const args = process.argv.slice(2);
  const json = args.includes('--json');
  const warn = args.includes('--warn');
  const paths = args.filter((arg) => !arg.startsWith('--'));
  if (paths.length === 0) {
    console.error('Usage: node scripts/provenance-scan.mjs [--json] [--warn] <file-or-directory...>');
    process.exit(2);
  }

  const files = [...new Set(paths.flatMap(walk))];
  const results = [];
  for (const file of files) {
    const stat = fs.statSync(file);
    if (stat.size > MAX_BYTES) {
      results.push({ file, skipped: `larger than ${MAX_BYTES} bytes` });
      continue;
    }
    const buffer = fs.readFileSync(file);
    let findings;
    try {
      findings = isProbablyText(buffer, file)
        ? scanText(buffer.toString('utf8'), file)
        : scanImage(new Uint8Array(buffer));
    } catch (error) {
      findings = [{ kind: 'unreadable', line: 0, detail: error instanceof Error ? error.message : 'could not scan file' }];
    }
    if (findings.length > 0) results.push({ file, findings });
  }

  if (json) {
    console.log(JSON.stringify({ scanned: files.length, results }, null, 2));
  } else {
    const withFindings = results.filter((result) => result.findings?.length);
    console.log(`Scanned ${files.length} file(s); ${withFindings.length} with findings.`);
    for (const result of withFindings) {
      console.log(`\n${path.relative(process.cwd(), result.file)}`);
      for (const finding of result.findings) {
        console.log(`  ${finding.kind}${finding.line ? ` (line ${finding.line})` : ''}: ${finding.detail}`);
      }
    }
  }

  const found = results.some((result) => result.findings?.length);
  process.exit(found && !warn ? 1 : 0);
}

main();
