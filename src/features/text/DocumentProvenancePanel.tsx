import { useMemo } from 'react';
import { FileSearch, Info, ShieldOff } from 'lucide-react';
import type { TextItem } from '../../lib/textAnalysis';
import { analyzeDocumentProvenance } from '../../lib/documentProvenance';
import {
  TEXT_PROVENANCE_KIND_LABELS,
  analyzeTextProvenance,
  stripTextProvenance,
} from '../../lib/textProvenance';
import './DocumentProvenancePanel.css';

export function DocumentProvenancePanel({
  item,
  showToast,
  onAddCleaned,
}: {
  item: TextItem;
  showToast: (message: string) => void;
  onAddCleaned: (text: string, fileName: string) => void;
}) {
  const report = useMemo(
    () => analyzeDocumentProvenance(item.content, item.fileName),
    [item.content, item.fileName],
  );
  const textProvenance = useMemo(
    () => analyzeTextProvenance(item.content),
    [item.content],
  );

  function stripConfirmed() {
    const result = stripTextProvenance(item.content, textProvenance.findings);
    if (result.removedFindings === 0) {
      showToast('No strippable text provenance wrappers found');
      return;
    }
    onAddCleaned(result.text, `clean-${item.fileName ?? 'text'}`);
    showToast(`Stripped ${result.removedFindings} text wrapper${result.removedFindings === 1 ? '' : 's'}`);
  }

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
        <div><span>Text wrappers</span><strong>{textProvenance.findings.length}</strong></div>
      </div>

      <section className="doc-prov-wrappers">
        <div className="doc-prov-wrap-head">
          <div>
            <h3>Text provenance wrappers</h3>
            <p>
              C2PA A.7/A.8/A.9 framing, VSRMark and Unicode Tag payloads. Detection
              is deterministic; signatures and claims are not verified here.
            </p>
          </div>
          <button
            className="action-tactile button-secondary"
            type="button"
            onClick={stripConfirmed}
            disabled={textProvenance.strippableCount === 0}
          >
            <ShieldOff size={14} /> Strip confirmed
          </button>
        </div>

        {textProvenance.findings.length === 0 ? (
          <p className="doc-prov-muted">No recognized C2PA text wrappers, VSRMark frames or tag payloads.</p>
        ) : (
          <div className="doc-prov-wrapper-list">
            {textProvenance.findings.map((finding, index) => (
              <div className="doc-prov-wrapper" key={`${finding.kind}-${finding.offset}-${index}`}>
                <div className="doc-prov-wrapper-head">
                  <span className={`doc-prov-kind ${finding.kind}`}>{TEXT_PROVENANCE_KIND_LABELS[finding.kind]}</span>
                  <code>line {finding.line}</code>
                  <span className="doc-prov-muted">{finding.length} chars</span>
                </div>
                <p>{finding.detail}</p>
                {finding.payload && (
                  <pre className="doc-prov-payload">{finding.payload}</pre>
                )}
                {finding.payloadPreview && (
                  <code className="doc-prov-payload-preview">{finding.payloadPreview}…</code>
                )}
                {finding.warning && (
                  <span className="doc-prov-wrapper-warning"><Info size={12} /> {finding.warning}</span>
                )}
              </div>
            ))}
          </div>
        )}
        <p className="doc-prov-note-line">{textProvenance.note}</p>
      </section>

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
