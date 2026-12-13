import { useMemo } from 'react';
import { Activity, Clipboard, Download, Info } from 'lucide-react';
import type { TextItem } from '../../lib/textAnalysis';
import { analyzeStylometry } from '../../lib/styleMetrics';
import { useStyleCriteria } from '../../lib/useStyleCriteria';
import { StyleCriteriaControls } from '../settings/StyleCriteriaControls';
import './StyleMetricsPanel.css';

function scoreTone(confidence: string): string {
  if (confidence === 'HIGH') return 'high';
  if (confidence === 'MEDIUM') return 'medium';
  if (confidence === 'LOW') return 'low';
  if (confidence === 'CLEAN') return 'clean';
  return 'uncalibrated';
}

export function StyleMetricsPanel({
  item,
  showToast,
}: {
  item: TextItem;
  showToast: (message: string) => void;
}) {
  const criteria = useStyleCriteria();
  const report = useMemo(
    () => analyzeStylometry(item.content, criteria),
    [item.content, criteria],
  );
  const scorePercent = report.score === null ? null : Math.round(report.score * 100);

  function copyReport() {
    navigator.clipboard?.writeText(JSON.stringify(report, null, 2));
    showToast('Stylometry report copied');
  }

  function downloadReport() {
    const blob = new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `watermark-stylometry-${(item.fileName ?? 'text').replace(/\.[^.]+$/, '')}.json`;
    anchor.click();
    URL.revokeObjectURL(url);
    showToast('Stylometry report downloaded');
  }

  return (
    <div className="txt-results style-panel">
      <div className="style-head">
        <div>
          <h3>Stylometry gauge</h3>
          <p>
            Weighted AI-style phrase markers, sentence burstiness and MATTR. Criteria
            are editable; this is a revision gauge, not a watermark detector or an
            authorship test.
          </p>
        </div>
        <div className="style-actions">
          <button className="action-tactile button-ghost" type="button" onClick={copyReport}>
            <Clipboard size={14} /> Copy JSON
          </button>
          <button className="action-tactile button-ghost" type="button" onClick={downloadReport}>
            <Download size={14} /> Download
          </button>
        </div>
      </div>

      <details className="style-criteria-panel">
        <summary>Adjust assessment criteria</summary>
        <StyleCriteriaControls showToast={showToast} />
      </details>

      <div className={`style-score-card ${scoreTone(report.confidence)}`}>
        <div className="style-score-main">
          <span>Composite score</span>
          <strong>{scorePercent === null ? '—' : `${scorePercent}%`}</strong>
          <span className={`style-confidence ${scoreTone(report.confidence)}`}>{report.confidence}</span>
        </div>
        <div className="style-gauge" aria-hidden="true">
          <div style={{ width: `${scorePercent ?? 0}%` }} />
        </div>
        <p>
          {report.status === 'no_criteria'
            ? 'No assessment criteria are enabled. Turn on at least one signal above.'
            : report.status === 'insufficient_length'
              ? `Uncalibrated: ${report.wordCount} words. At least 30 are needed for a score.`
              : report.confidence === 'HIGH'
              ? 'Strong formulaic-signal cluster. Read the marked spans before editing.'
              : report.confidence === 'MEDIUM'
                ? 'Some formulaic signals. Check whether the markers are deliberate.'
                : report.confidence === 'LOW'
                  ? 'Weak formulaic signal. Style alone is not evidence of AI authorship.'
                  : 'No strong formulaic cluster in this sample.'}
        </p>
        <p className="style-score-audit">
          Same text + different criteria = a different score. Export the criteria to
          compare or reproduce a run.
        </p>
      </div>

      <div className="style-stats">
        <div><span>Words</span><strong>{report.wordCount.toLocaleString()}</strong></div>
        <div><span>Sentences</span><strong>{report.sentenceCount.toLocaleString()}</strong></div>
        <div><span>MATTR</span><strong>{report.mattr.toFixed(3)}</strong></div>
        <div><span>Burstiness CV</span><strong>{report.burstinessCv === null ? '—' : report.burstinessCv.toFixed(3)}</strong></div>
        <div><span>Markers /100w</span><strong>{report.markerDensityPer100Words.toFixed(2)}</strong></div>
        <div><span>Weighted markers</span><strong>{report.weightedMarkerCount.toFixed(1)}</strong></div>
        <div><span>Em dashes</span><strong>{report.emDashCount}</strong></div>
      </div>

      <div className="style-section">
        <div className="style-section-head">
          <div>
            <h4>Marker spans</h4>
            <p>Phrases are weighted and kept with their line and surrounding text.</p>
          </div>
          <span className="style-badge"><Activity size={12} /> {report.markerCount} matches</span>
        </div>

        {report.markers.length === 0 ? (
          <p className="style-empty">No phrase markers from the built-in list.</p>
        ) : (
          <div className="style-marker-list">
            {report.markers.map((marker) => (
              <div className="style-marker" key={marker.label}>
                <div className="style-marker-head">
                  <strong>{marker.label}</strong>
                  <span>×{marker.count}</span>
                  <em>weight {marker.weight.toFixed(1)}</em>
                </div>
                {marker.spans.map((span, index) => (
                  <div className="style-span" key={`${span.start}-${index}`}>
                    <code>line {span.line}</code>
                    <span>{span.sample}</span>
                  </div>
                ))}
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="style-notes">
        <Info size={14} />
        <div>
          {report.notes.map((note) => <p key={note}>{note}</p>)}
        </div>
      </div>
    </div>
  );
}
