/**
 * Inspect document-level provenance declarations without rewriting the file.
 *
 * Markdown frontmatter and HTML meta tags are common places for generator,
 * model, C2PA or "AI-generated" declarations. Keys and values are treated
 * differently on purpose: a key named `generator` is a claim about the
 * document, while a vendor name in ordinary prose is not. Nothing here edits
 * YAML or HTML; callers must make any removal explicit.
 */

export type DocumentFormat = 'markdown' | 'html' | 'text';

export type DocumentFindingKind = 'frontmatter-key' | 'frontmatter-value' | 'html-meta' | 'marker';

export interface DocumentProvenanceFinding {
  kind: DocumentFindingKind;
  label: string;
  key?: string;
  value?: string;
  offset: number;
  line: number;
  reason: string;
}

export interface DocumentProvenanceReport {
  format: DocumentFormat;
  findings: DocumentProvenanceFinding[];
  frontmatterCount: number;
  metaCount: number;
  markerCount: number;
  note: string;
}

const GENERATOR_KEYS = new Set([
  'generator', 'generated_by', 'generatedby', 'generated-with', 'generated_with',
  'created_with', 'createdwith', 'created-with', 'made_with', 'madewith',
  'made-with', 'written_by', 'writtenby', 'written-by', 'produced_by',
  'producedby', 'produced-by', 'authored_by', 'authoredby', 'authored-by',
  'creator', 'producer', 'software', 'tool', 'engine', 'model', 'llm',
]);

const PROVENANCE_KEYS = new Set([
  ...GENERATOR_KEYS,
  'ai', 'ai_generated', 'ai-generated', 'aigc', 'claude', 'anthropic', 'openai',
  'gemini', 'synthid', 'c2pa', 'content_credentials', 'contentcredentials',
  'content-credentials', 'provenance', 'digital_source_type',
  'digitalsourcetype', 'digital-source-type', 'contentauth',
]);

const VALUE_MARKERS = /\bc2pa\b|content[-_ ]?credentials?|contentauth|\bcai:|\bsynthid\b|\baigc\b|digital[-_ ]?source[-_ ]?type|(?:trained|composite)?algorithmic[-_ ]?media|(?:generated|created|made|written|produced|authored)\s+(?:with|by|using)\b/i;

const GLOBAL_MARKERS = /\bc2pa\b|content[-_ ]?credentials?|contentauth|\bcai:|\bsynthid\b|\baigc\b|digital[-_ ]?source[-_ ]?type|(?:trained|composite)?algorithmic[-_ ]?media/gi;

function lineAt(text: string, offset: number): number {
  let line = 1;
  for (let index = 0; index < offset && index < text.length; index += 1) {
    if (text[index] === '\n') line += 1;
  }
  return line;
}

function cleanValue(raw: string): string {
  return raw.trim().replace(/^["']|["']$/g, '').trim();
}

function detectFormat(fileName: string | null | undefined, text: string): DocumentFormat {
  const name = (fileName ?? '').toLowerCase();
  if (/\.(md|markdown|mdx)$/.test(name)) return 'markdown';
  if (/\.(html?|xhtml)$/.test(name)) return 'html';
  const head = text.slice(0, 200).trimStart().toLowerCase();
  if (head.startsWith('<!doctype html') || head.startsWith('<html') || head.startsWith('<meta')) return 'html';
  if (/^---\s*\n/.test(text)) return 'markdown';
  return 'text';
}

function parseFrontmatter(text: string): { body: string; start: number; end: number } | null {
  const match = /^(?:\uFEFF)?---[ \t]*\r?\n([\s\S]*?)\r?\n(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/.exec(text);
  if (!match) return null;
  return {
    body: match[1],
    start: match.index,
    end: match.index + match[0].length,
  };
}

function analyzeFrontmatter(
  text: string,
  start: number,
  body: string,
): DocumentProvenanceFinding[] {
  const findings: DocumentProvenanceFinding[] = [];
  const lines = body.split(/\r?\n/);
  const keys = new Map<string, string>();
  let cursor = start + 4;

  for (const line of lines) {
    if (/^\s*(?:#|$)/.test(line) || /^\s+/.test(line)) {
      cursor += line.length + 1;
      continue;
    }
    const pair = /^([A-Za-z0-9_.-]+)\s*:\s*(.*)$/.exec(line);
    if (pair) {
      keys.set(pair[1].toLowerCase(), cleanValue(pair[2]));
    }
    cursor += line.length + 1;
  }

  // Claude Code agent/skill shape: model/tools are configuration, not provenance.
  const agentShape = keys.has('name') && keys.has('description') &&
    (keys.has('tools') || keys.has('allowed-tools'));

  cursor = start + 4;
  for (const line of lines) {
    const pair = /^([A-Za-z0-9_.-]+)\s*:\s*(.*)$/.exec(line);
    if (pair) {
      const key = pair[1].toLowerCase();
      const value = cleanValue(pair[2]);
      const agentConfigKey = agentShape && (key === 'model' || key === 'tools' || key === 'allowed-tools');
      const keyIsProvenance = PROVENANCE_KEYS.has(key) && !agentConfigKey;
      const valueIsProvenance = VALUE_MARKERS.test(value);

      if (keyIsProvenance) {
        findings.push({
          kind: 'frontmatter-key',
          label: key,
          key,
          value,
          offset: cursor + line.indexOf(':') + 1,
          line: lineAt(text, cursor),
          reason: GENERATOR_KEYS.has(key)
            ? 'Generator/model key in document frontmatter'
            : 'Provenance-related key in document frontmatter',
        });
      } else if (valueIsProvenance) {
        findings.push({
          kind: 'frontmatter-value',
          label: key,
          key,
          value,
          offset: cursor + line.indexOf(':') + 1,
          line: lineAt(text, cursor),
          reason: 'Frontmatter value explicitly names a provenance/watermark mechanism',
        });
      }
    }
    cursor += line.length + 1;
  }
  return findings;
}

function analyzeHtml(text: string): DocumentProvenanceFinding[] {
  const findings: DocumentProvenanceFinding[] = [];
  const metaRe = /<meta\b[^>]*>/gi;
  let match: RegExpExecArray | null;
  while ((match = metaRe.exec(text)) !== null) {
    const tag = match[0];
    const nameMatch = /\b(?:name|property)\s*=\s*["']([^"']+)["']/i.exec(tag);
    const contentMatch = /\bcontent\s*=\s*["']([^"']*)["']/i.exec(tag);
    const name = nameMatch?.[1] ?? '';
    const content = contentMatch?.[1] ?? '';
    const key = name.toLowerCase();
    if (!PROVENANCE_KEYS.has(key) && !VALUE_MARKERS.test(content)) continue;
    findings.push({
      kind: 'html-meta',
      label: name || 'meta',
      key: name,
      value: content,
      offset: match.index,
      line: lineAt(text, match.index),
      reason: PROVENANCE_KEYS.has(key)
        ? 'Provenance-related HTML meta key'
        : 'HTML meta value names a provenance/watermark mechanism',
    });
  }
  return findings;
}

function analyzeMarkers(text: string): DocumentProvenanceFinding[] {
  const findings: DocumentProvenanceFinding[] = [];
  const re = new RegExp(GLOBAL_MARKERS.source, 'gi');
  let match: RegExpExecArray | null;
  const seen = new Set<number>();
  while ((match = re.exec(text)) !== null) {
    if (seen.has(match.index)) continue;
    seen.add(match.index);
    findings.push({
      kind: 'marker',
      label: match[0],
      offset: match.index,
      line: lineAt(text, match.index),
      reason: 'Document text mentions a provenance/watermark mechanism',
    });
  }
  return findings;
}

export function analyzeDocumentProvenance(
  text: string,
  fileName?: string | null,
): DocumentProvenanceReport {
  const format = detectFormat(fileName, text);
  const findings: DocumentProvenanceFinding[] = [];
  const frontmatter = parseFrontmatter(text);

  if (frontmatter) {
    findings.push(...analyzeFrontmatter(text, frontmatter.start, frontmatter.body));
  }
  if (format === 'html') {
    findings.push(...analyzeHtml(text));
  }
  findings.push(...analyzeMarkers(text));

  const frontmatterCount = findings.filter((finding) => finding.kind.startsWith('frontmatter')).length;
  const metaCount = findings.filter((finding) => finding.kind === 'html-meta').length;
  const markerCount = findings.filter((finding) => finding.kind === 'marker').length;

  return {
    format,
    findings,
    frontmatterCount,
    metaCount,
    markerCount,
    note: 'Inspection only. Keys and meta tags are not removed here. A mention can be documentation, not a watermark. Make removal explicit and review the result.',
  };
}
