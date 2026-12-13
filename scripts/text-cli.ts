#!/usr/bin/env tsx
/**
 * Deterministic text CLI for agents and scripts.
 *
 * Everything runs locally. The CLI never calls a model, never uploads text, and
 * never overwrites an input file unless --in-place is explicit.
 *
 * Commands:
 *   analyze         Full JSON report: metrics, Unicode, writing, stylometry, document provenance
 *   check           Exit 1 when configured findings are present
 *   clean-unicode   Apply the deterministic hidden-Unicode cleaner
 *   unslop          Apply the deterministic phrase/formatting pass
 *   style           Stylometry JSON only
 *   doc             Document provenance JSON only
 */
import { readFileSync, writeFileSync, existsSync, statSync } from 'node:fs';
import { resolve, basename } from 'node:path';
import { parseArgs } from 'node:util';
import { analyzeText } from '../src/lib/textAnalysis';
import { analyzeWriting } from '../src/lib/writingAnalysis';
import { analyzeStylometry } from '../src/lib/styleMetrics';
import { DEFAULT_STYLE_CRITERIA, normalizeStyleCriteria, type StyleCriteria } from '../src/lib/styleCriteria';
import {
  CLEAN_PRESET_DEFS,
  HIDDEN_CATEGORY_DEFS,
  cleanHiddenCharacters,
  cleanPresetOptions,
  defaultHiddenCleanOptions,
  scanHiddenCharacters,
  type CleanPresetId,
  type HiddenCategoryId,
  type HiddenCleanOptions,
} from '../src/lib/textForensics';
import { analyzeDocumentProvenance } from '../src/lib/documentProvenance';
import { detectConfusables } from '../src/lib/confusables';
import {
  analyzeTextProvenance,
  stripTextProvenance,
  type TextProvenanceKind,
} from '../src/lib/textProvenance';
import { applyUnslop, detectUnslopPatterns } from '../src/lib/transform';

const SCHEMA = 'watermark.text-cli/1.0';
const MAX_INPUT_BYTES = 32 * 1024 * 1024;
const TEXT_EXTENSIONS = new Set([
  '.txt', '.md', '.markdown', '.mdx', '.html', '.htm', '.xhtml', '.json',
  '.jsonld', '.yaml', '.yml', '.xml', '.svg', '.csv', '.log', '.ini', '.cfg',
  '.ts', '.tsx', '.js', '.jsx', '.css', '.py', '.go', '.rs', '.java', '.c',
  '.cpp', '.h', '.rb', '.php', '.sql', '.sh', '.toml',
]);

type Json = Record<string, unknown>;

function usage(): string {
  return `Watermark text CLI — deterministic, local, JSON-first.

Usage:
  npx tsx scripts/text-cli.ts <command> <file|-> [options]
  npm run --silent text -- <command> <file|-> [options]

Text input only. Binary/container files are refused; use the browser tools for
documents, images and media.

Commands:
  analyze         Full report (text metrics, hidden Unicode, writing, stylometry, document provenance)
  check           Fail on hidden Unicode / provenance declarations / confusables / style threshold
  clean-unicode   Clean hidden Unicode (prints cleaned text unless --json)
  unslop          Apply deterministic phrase/formatting replacements
  style           Stylometry only
  doc             Markdown frontmatter / HTML meta provenance only
  text-provenance C2PA A.7/A.8/A.9, VSRMark and Unicode Tag wrappers

Common options:
  --json                 JSON output (default for analyze/check/style/doc)
  --compact              Compact JSON
  --out <path>           Write transformed text to a file
  --in-place             Allow --out to replace the input
  --help                 Show this help

analyze options:
  --pov auto|first|second|third
  --include-dialogue     Include quoted dialogue in POV counts (default: excluded)
  --criteria <path>      Style criteria JSON (exported from Settings)

check options:
  --fail-on hidden,provenance,confusables,style
  --style-threshold <0..1>   Default 0.75

clean-unicode options:
  --preset safe|strict|maximum   Default strict
  --enable id,id         Enable categories after the preset
  --disable id,id        Disable categories after the preset
  --strip-context        Do not preserve emoji/script glue or valid bidi
  --show-changes         Include the per-codepoint change ledger in JSON

unslop options:
  --show-patterns        Include every matched replacement in JSON

text-provenance options:
  --strip                Strip recognized wrappers and print/write the result
  --kinds a7,a8,a9,vsrmark,tags   Limit stripping to selected kinds
  --out <path>           Write stripped text to a file
  --in-place             Allow --out to replace the input

Categories:
  ${HIDDEN_CATEGORY_DEFS.map((def) => def.id).join(', ')}

Examples:
  npm run text -- analyze draft.md
  npm run text -- check draft.md --fail-on hidden,provenance
  npm run text -- clean-unicode draft.md --preset strict --out draft.clean.md
  npm run text -- unslop draft.md --out draft.tight.md
  cat draft.md | npm run text -- style -
`;
}

function looksLikeText(buffer: Buffer, name: string): boolean {
  const extension = name.slice(name.lastIndexOf('.')).toLowerCase();
  if (TEXT_EXTENSIONS.has(extension)) return true;
  const sample = buffer.subarray(0, 4096);
  if (sample.includes(0)) return false;
  let controls = 0;
  for (const byte of sample) {
    if (byte < 9 || (byte > 13 && byte < 32)) controls += 1;
  }
  return controls / Math.max(1, sample.length) < 0.02;
}

function decodeText(buffer: Buffer, name: string): string {
  if (!looksLikeText(buffer, name)) {
    throw new Error(`${name} looks like a binary/container file; this CLI only accepts text. Use the browser tools for documents and media.`);
  }
  return buffer.toString('utf8');
}

function readInput(pathArg: string): { text: string; name: string; bytes: number } {
  if (pathArg === '-') {
    const buffer = readFileSync(0);
    if (buffer.byteLength > MAX_INPUT_BYTES) {
      throw new Error(`stdin is larger than ${MAX_INPUT_BYTES} bytes`);
    }
    return { text: decodeText(buffer, 'stdin'), name: 'stdin', bytes: buffer.byteLength };
  }
  const full = resolve(pathArg);
  if (!existsSync(full)) throw new Error(`not found: ${pathArg}`);
  const stat = statSync(full);
  if (!stat.isFile()) throw new Error(`not a file: ${pathArg}`);
  if (stat.size > MAX_INPUT_BYTES) throw new Error(`file is larger than ${MAX_INPUT_BYTES} bytes`);
  const buffer = readFileSync(full);
  return { text: decodeText(buffer, basename(full)), name: basename(full), bytes: buffer.byteLength };
}

function writeOutput(
  text: string,
  inputPath: string,
  out: string | undefined,
  inPlace: boolean,
): void {
  if (!out) {
    process.stdout.write(text);
    return;
  }
  const target = resolve(out);
  if (inputPath !== '-' && target === resolve(inputPath) && !inPlace) {
    throw new Error('refusing to overwrite the input; pass --in-place or choose another --out');
  }
  writeFileSync(target, text, 'utf8');
}

function outputJson(value: unknown, compact: boolean): void {
  process.stdout.write(`${JSON.stringify(value, null, compact ? 0 : 2)}\n`);
}

function meta(input: { name: string; bytes: number }, command: string): Json {
  return {
    schema: SCHEMA,
    tool: 'watermark',
    command,
    generatedAt: new Date().toISOString(),
    localOnly: true,
    input: { name: input.name, bytes: input.bytes },
  };
}

function readCriteria(pathArg: unknown): StyleCriteria {
  if (typeof pathArg !== 'string' || !pathArg) return DEFAULT_STYLE_CRITERIA;
  const full = resolve(pathArg);
  if (!existsSync(full)) throw new Error(`criteria file not found: ${pathArg}`);
  const parsed = JSON.parse(readFileSync(full, 'utf8')) as { criteria?: StyleCriteria } | StyleCriteria;
  return normalizeStyleCriteria('criteria' in parsed && parsed.criteria ? parsed.criteria : parsed);
}

function analyze(rest: string[]): void {
  const { values, positionals } = parseArgs({
    args: rest,
    allowPositionals: true,
    options: {
      json: { type: 'boolean', default: true },
      compact: { type: 'boolean', default: false },
      pov: { type: 'string', default: 'auto' },
      'include-dialogue': { type: 'boolean', default: false },
      criteria: { type: 'string' },
      help: { type: 'boolean', default: false },
    },
  });
  if (values.help || positionals.length === 0) {
    process.stdout.write(usage());
    return;
  }
  const input = readInput(positionals[0]);
  const criteria = readCriteria(values.criteria);
  const textAnalysis = analyzeText(input.text);
  const writing = analyzeWriting(input.text, {
    pov: values.pov as 'auto' | 'first' | 'second' | 'third',
    ignoreDialogue: !values['include-dialogue'],
  });
  outputJson({
    ...meta(input, 'analyze'),
    text: {
      characters: input.text.length,
      words: textAnalysis.wordCount,
      sentences: textAnalysis.sentenceCount,
      paragraphs: textAnalysis.paragraphCount,
      lines: textAnalysis.lineCount,
      styleScore: textAnalysis.aiConfidence,
      styleSignals: textAnalysis.aiSignals,
    },
    hiddenUnicode: scanHiddenCharacters(input.text),
    confusables: detectConfusables(input.text),
    document: analyzeDocumentProvenance(input.text, input.name),
    writing,
    stylometry: analyzeStylometry(input.text, criteria),
    textProvenance: analyzeTextProvenance(input.text),
  }, Boolean(values.compact));
}

function check(rest: string[]): void {
  const { values, positionals } = parseArgs({
    args: rest,
    allowPositionals: true,
    options: {
      json: { type: 'boolean', default: true },
      compact: { type: 'boolean', default: false },
      'fail-on': { type: 'string', default: 'hidden,provenance' },
      'style-threshold': { type: 'string', default: '0.75' },
      criteria: { type: 'string' },
      help: { type: 'boolean', default: false },
    },
  });
  if (values.help || positionals.length === 0) {
    process.stdout.write(usage());
    return;
  }
  const input = readInput(positionals[0]);
  const failOn = new Set(String(values['fail-on']).split(',').map((item) => item.trim()).filter(Boolean));
  const threshold = Number(values['style-threshold']);
  if (!Number.isFinite(threshold) || threshold < 0 || threshold > 1) {
    throw new Error('--style-threshold must be between 0 and 1');
  }

  const criteria = readCriteria(values.criteria);
  const hidden = scanHiddenCharacters(input.text);
  const document = analyzeDocumentProvenance(input.text, input.name);
  const confusables = detectConfusables(input.text);
  const style = analyzeStylometry(input.text, criteria);
  const provenanceDeclarations = document.findings.filter((finding) => finding.kind !== 'marker');
  const textProvenance = analyzeTextProvenance(input.text);
  const findings: { kind: string; count: number; detail: string }[] = [];

  if (failOn.has('hidden') && hidden.totalSignals > 0) {
    findings.push({
      kind: 'hidden-unicode',
      count: hidden.totalSignals,
      detail: `Known hidden-Unicode carriers: ${Object.entries(hidden.byCategory).filter(([, count]) => count > 0).map(([id, count]) => `${id}=${count}`).join(', ')}`,
    });
  }
  if (failOn.has('provenance') && provenanceDeclarations.length > 0) {
    findings.push({
      kind: 'document-provenance',
      count: provenanceDeclarations.length,
      detail: provenanceDeclarations.map((finding) => `${finding.kind}:${finding.label}`).join(', '),
    });
  }
  if (failOn.has('text-provenance') && textProvenance.findings.length > 0) {
    findings.push({
      kind: 'text-provenance',
      count: textProvenance.findings.length,
      detail: textProvenance.findings.map((finding) => finding.kind).join(', '),
    });
  }
  if (failOn.has('confusables') && confusables.hits.length > 0) {
    findings.push({
      kind: 'confusables',
      count: confusables.hits.length,
      detail: confusables.hits.map((hit) => `${hit.word}->${hit.skeleton}`).join(', '),
    });
  }
  if (failOn.has('style') && style.score !== null && style.score >= threshold) {
    findings.push({
      kind: 'style-score',
      count: 1,
      detail: `score ${style.score.toFixed(3)} >= ${threshold} (${style.confidence})`,
    });
  }

  outputJson({
    ...meta(input, 'check'),
    ok: findings.length === 0,
    threshold,
    failOn: [...failOn],
    findings,
    summary: {
      hiddenSignals: hidden.totalSignals,
      provenanceDeclarations: provenanceDeclarations.length,
      markers: document.markerCount,
      confusableWords: confusables.hits.length,
      textProvenanceWrappers: textProvenance.findings.length,
      styleScore: style.score,
      styleConfidence: style.confidence,
    },
  }, Boolean(values.compact));
  process.exitCode = findings.length > 0 ? 1 : 0;
}

function cleanUnicode(rest: string[]): void {
  const { values, positionals } = parseArgs({
    args: rest,
    allowPositionals: true,
    options: {
      json: { type: 'boolean', default: false },
      compact: { type: 'boolean', default: false },
      out: { type: 'string' },
      'in-place': { type: 'boolean', default: false },
      preset: { type: 'string', default: 'strict' },
      enable: { type: 'string' },
      disable: { type: 'string' },
      'strip-context': { type: 'boolean', default: false },
      'show-changes': { type: 'boolean', default: false },
      help: { type: 'boolean', default: false },
    },
  });
  if (values.help || positionals.length === 0) {
    process.stdout.write(usage());
    return;
  }
  const preset = String(values.preset);
  if (!['safe', 'strict', 'maximum'].includes(preset)) {
    throw new Error(`unknown preset: ${preset}`);
  }
  const input = readInput(positionals[0]);
  const enabled = cleanPresetOptions(preset as CleanPresetId) ?? defaultHiddenCleanOptions();
  const applyList = (raw: unknown, value: boolean): void => {
    if (typeof raw !== 'string') return;
    for (const id of raw.split(',').map((item) => item.trim()).filter(Boolean)) {
      if (!(id in enabled)) throw new Error(`unknown category: ${id}`);
      enabled[id as HiddenCategoryId] = value;
    }
  };
  applyList(values.enable, true);
  applyList(values.disable, false);
  const options: HiddenCleanOptions = { preserveContextual: !values['strip-context'] };
  const result = cleanHiddenCharacters(input.text, enabled, options);

  if (values.json) {
    outputJson({
      ...meta(input, 'clean-unicode'),
      preset,
      enabled,
      output: {
        text: result.text,
        characters: result.text.length,
      },
      totalChanged: result.totalChanged,
      preservedContextual: result.preservedContextual,
      removed: result.removed,
      replaced: result.replaced,
      preserved: result.preserved,
      changesTruncated: result.changesTruncated,
      changes: values['show-changes'] ? result.changes : undefined,
    }, Boolean(values.compact));
    if (values.out) {
      writeOutput(result.text, positionals[0], values.out as string, Boolean(values['in-place']));
    }
    return;
  }

  writeOutput(result.text, positionals[0], values.out as string | undefined, Boolean(values['in-place']));
  if (result.totalChanged > 0) {
    process.stderr.write(`changed ${result.totalChanged}; preserved ${result.preservedContextual} context glue\n`);
  }
}

function unslop(rest: string[]): void {
  const { values, positionals } = parseArgs({
    args: rest,
    allowPositionals: true,
    options: {
      json: { type: 'boolean', default: false },
      compact: { type: 'boolean', default: false },
      out: { type: 'string' },
      'in-place': { type: 'boolean', default: false },
      'show-patterns': { type: 'boolean', default: false },
      help: { type: 'boolean', default: false },
    },
  });
  if (values.help || positionals.length === 0) {
    process.stdout.write(usage());
    return;
  }
  const input = readInput(positionals[0]);
  const patterns = detectUnslopPatterns(input.text);
  const result = applyUnslop(input.text, patterns);

  if (values.json) {
    outputJson({
      ...meta(input, 'unslop'),
      output: { text: result.text, characters: result.transformedLength },
      changeCount: result.changeCount,
      originalLength: result.originalLength,
      transformedLength: result.transformedLength,
      patterns: values['show-patterns'] ? result.patternsFound : undefined,
      patternCount: result.patternsFound.length,
      note: 'Deterministic replacements only. Review the output; this does not remove a statistical watermark.',
    }, Boolean(values.compact));
    if (values.out) {
      writeOutput(result.text, positionals[0], values.out as string, Boolean(values['in-place']));
    }
    return;
  }

  writeOutput(result.text, positionals[0], values.out as string | undefined, Boolean(values['in-place']));
  if (result.changeCount > 0) {
    process.stderr.write(`changed ${result.changeCount}; ${result.patternsFound.length} pattern(s)\n`);
  }
}

function textProvenance(rest: string[]): void {
  const { values, positionals } = parseArgs({
    args: rest,
    allowPositionals: true,
    options: {
      json: { type: 'boolean', default: true },
      compact: { type: 'boolean', default: false },
      strip: { type: 'boolean', default: false },
      out: { type: 'string' },
      'in-place': { type: 'boolean', default: false },
      kinds: { type: 'string' },
      help: { type: 'boolean', default: false },
    },
  });
  if (values.help || positionals.length === 0) {
    process.stdout.write(usage());
    return;
  }
  const input = readInput(positionals[0]);
  const report = analyzeTextProvenance(input.text);
  if (!values.strip) {
    outputJson({ ...meta(input, 'text-provenance'), ...report }, Boolean(values.compact));
    return;
  }

  const kindMap: Record<string, TextProvenanceKind> = {
    a7: 'c2pa-a7', a8: 'c2pa-a8', a9: 'c2pa-a9',
    vsrmark: 'vsrmark', tags: 'unicode-tags', 'unicode-tags': 'unicode-tags',
  };
  const kinds = typeof values.kinds === 'string'
    ? values.kinds.split(',').map((item) => item.trim()).filter(Boolean).map((item) => {
      const kind = kindMap[item];
      if (!kind) throw new Error(`unknown provenance kind: ${item}`);
      return kind;
    })
    : undefined;
  const stripped = stripTextProvenance(input.text, report.findings, kinds);

  if (values.json) {
    outputJson({
      ...meta(input, 'text-provenance'),
      strip: true,
      removedFindings: stripped.removedFindings,
      removedRanges: stripped.removedRanges,
      output: { text: stripped.text, characters: stripped.text.length },
      findings: report.findings,
      note: 'Framing was removed deterministically. No signature verification was performed.',
    }, Boolean(values.compact));
    if (values.out) {
      writeOutput(stripped.text, positionals[0], values.out as string, Boolean(values['in-place']));
    }
    return;
  }

  writeOutput(stripped.text, positionals[0], values.out as string | undefined, Boolean(values['in-place']));
  if (stripped.removedFindings > 0) {
    process.stderr.write(`stripped ${stripped.removedFindings} wrapper(s), ${stripped.removedRanges} range(s)
`);
  }
}

function style(rest: string[]): void {
  const { values, positionals } = parseArgs({
    args: rest,
    allowPositionals: true,
    options: {
      compact: { type: 'boolean', default: false },
      criteria: { type: 'string' },
      help: { type: 'boolean', default: false },
    },
  });
  if (values.help || positionals.length === 0) {
    process.stdout.write(usage());
    return;
  }
  const input = readInput(positionals[0]);
  const criteria = readCriteria(values.criteria);
  outputJson({ ...meta(input, 'style'), ...analyzeStylometry(input.text, criteria) }, Boolean(values.compact));
}

function doc(rest: string[]): void {
  const { values, positionals } = parseArgs({
    args: rest,
    allowPositionals: true,
    options: {
      compact: { type: 'boolean', default: false },
      help: { type: 'boolean', default: false },
    },
  });
  if (values.help || positionals.length === 0) {
    process.stdout.write(usage());
    return;
  }
  const input = readInput(positionals[0]);
  outputJson({ ...meta(input, 'doc'), ...analyzeDocumentProvenance(input.text, input.name) }, Boolean(values.compact));
}

function main(): void {
  const [command, ...rest] = process.argv.slice(2);
  if (!command || command === '--help' || command === '-h' || command === 'help') {
    process.stdout.write(usage());
    return;
  }
  switch (command) {
    case 'analyze': analyze(rest); break;
    case 'check': check(rest); break;
    case 'clean-unicode': cleanUnicode(rest); break;
    case 'unslop': unslop(rest); break;
    case 'style': style(rest); break;
    case 'doc': doc(rest); break;
    case 'text-provenance': textProvenance(rest); break;
    default:
      throw new Error(`unknown command: ${command}. Run with --help.`);
  }
}

try {
  main();
} catch (error) {
  process.stderr.write(`watermark-text: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 2;
}
