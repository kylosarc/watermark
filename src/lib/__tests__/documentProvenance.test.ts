import { describe, expect, it } from 'vitest';
import { analyzeDocumentProvenance } from '../documentProvenance';

describe('analyzeDocumentProvenance', () => {
  it('finds generator and provenance keys in Markdown frontmatter', () => {
    const md = '---\ntitle: Draft\ngenerator: Claude\ncreated_with: ChatGPT\n---\nBody text.';
    const report = analyzeDocumentProvenance(md, 'draft.md');

    expect(report.format).toBe('markdown');
    expect(report.findings.some((finding) => finding.key === 'generator')).toBe(true);
    expect(report.findings.some((finding) => finding.key === 'created_with')).toBe(true);
    expect(report.findings.every((finding) => finding.line >= 1)).toBe(true);
  });

  it('does not treat agent model/tools config as provenance', () => {
    const md = [
      '---',
      'name: inbox-router',
      'description: Routes mail.',
      'tools: Read, Write',
      'model: claude-opus',
      '---',
    ].join('\n');
    const report = analyzeDocumentProvenance(md, 'agent.md');

    expect(report.findings.some((finding) => finding.key === 'model')).toBe(false);
    expect(report.findings.some((finding) => finding.key === 'tools')).toBe(false);
  });

  it('still catches an explicit provenance value inside an agent definition', () => {
    const md = [
      '---',
      'name: inbox-router',
      'description: Generated with Claude Code',
      'tools: Read, Write',
      '---',
    ].join('\n');
    const report = analyzeDocumentProvenance(md, 'agent.md');

    expect(report.findings.some((finding) => finding.reason.includes('explicitly names'))).toBe(true);
  });

  it('finds HTML generator meta tags and free-text markers', () => {
    const html = '<html><head><meta name="generator" content="Claude"><meta name="description" content="A page about C2PA manifests."></head></html>';
    const report = analyzeDocumentProvenance(html, 'page.html');

    expect(report.format).toBe('html');
    expect(report.metaCount).toBeGreaterThanOrEqual(2);
    expect(report.findings.some((finding) => finding.kind === 'html-meta' && finding.key === 'generator')).toBe(true);
  });

  it('reports markers in plain prose without claiming a watermark is present', () => {
    const report = analyzeDocumentProvenance('This article explains SynthID and C2PA.', 'notes.txt');

    expect(report.format).toBe('text');
    expect(report.markerCount).toBeGreaterThan(0);
    expect(report.note).toContain('Inspection only');
    expect(report.note).toContain('not a watermark');
  });
});
