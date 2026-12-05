import { useMemo } from 'react';
import { FileSearch, Info } from 'lucide-react';
import type { TextItem } from '../../lib/textAnalysis';
import { analyzeDocumentProvenance } from '../../lib/documentProvenance';
import './DocumentProvenancePanel.css';

export function DocumentProvenancePanel({ item }: { item: TextItem }) {
  const report = useMemo(
    () => analyzeDocumentProvenance(item.content, item.fileName),
    [item.content, item.fileName],
  );

  return (
    <div className="txt-results doc-prov-panel">
      <div className="doc-prov-head">
        <div>
          <h3>Document provenance</h3>
          <p>
            Inspect Markdown frontmatter, HTML meta tags and explicit provenance markers.
            Nothing is removed or rewritten here.
          </p>
        </div>
        <span className="doc-prov-format">{report.format}</span>
      </div>

      <div className="doc-prov-stats">
        <div><span>Frontmatter</span><strong>{report.frontmatterCount}</strong></div>
        <div><span>HTML meta</span><strong>{report.metaCount}</strong></div>
        <div><span>Text markers</span><strong>{report.markerCount}</strong></div>
        <div><span>Total findings</span><strong>{report.findings.length}</strong></div>
      </div>

      {report.findings.length === 0 ? (
        <div className="doc-prov-empty">
          <FileSearch size={18} />
          <div>
            <strong>No provenance-shaped document declarations found.</strong>
            <span>This checks known frontmatter keys, meta tags and explicit markers. It is not proof that no provenance exists.</span>
          </div>
        </div>
      ) : (
        <div className="doc-prov-table-wrap">
          <table className="doc-prov-table">
            <thead>
              <tr>
                <th>Line</th>
                <th>Kind</th>
                <th>Key / marker</th>
                <th>Value</th>
                <th>Why it was flagged</th>
              </tr>
            </thead>
            <tbody>
              {report.findings.map((finding, index) => (
                <tr key={`${finding.offset}-${finding.kind}-${index}`}>
                  <td><code>{finding.line}</code></td>
                  <td><span className={`doc-prov-kind ${finding.kind}`}>{finding.kind.replace('-', ' ')}</span></td>
                  <td><code>{finding.label}</code></td>
                  <td className="doc-prov-value">{finding.value || '—'}</td>
                  <td>{finding.reason}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="doc-prov-note">
        <Info size={14} />
        <p>{report.note}</p>
      </div>
    </div>
  );
}
