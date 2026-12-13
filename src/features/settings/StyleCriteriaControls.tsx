import { useRef, useState } from 'react';
import { Download, Plus, RotateCcw, Search, Trash2, Upload } from 'lucide-react';
import {
  DEFAULT_STYLE_CRITERIA,
  STYLE_CRITERION_DEFS,
  newCustomTerm,
  resetStyleCriteria,
  storeStyleCriteria,
  type StyleCriteria,
  type StyleCriterionId,
} from '../../lib/styleCriteria';
import { useStyleCriteria } from '../../lib/useStyleCriteria';
import { BUILT_IN_MARKERS } from '../../lib/styleMetrics';
import './StyleCriteriaControls.css';

const EXPORT_SCHEMA = 'watermark.style-criteria/1.0';

export function StyleCriteriaControls({
  showToast,
}: {
  showToast?: (message: string) => void;
}) {
  const criteria = useStyleCriteria();
  const [phrase, setPhrase] = useState('');
  const [label, setLabel] = useState('');
  const [weight, setWeight] = useState('1');
  const [markerQuery, setMarkerQuery] = useState('');
  const importRef = useRef<HTMLInputElement>(null);

  function update(next: Partial<StyleCriteria>) {
    storeStyleCriteria({ ...criteria, ...next });
  }

  function toggle(id: StyleCriterionId) {
    update({ enabled: { ...criteria.enabled, [id]: !criteria.enabled[id] } });
  }

  function addTerm() {
    const trimmed = phrase.trim();
    if (!trimmed) return;
    const parsedWeight = Number(weight);
    update({
      customTerms: [
        ...criteria.customTerms,
        {
          ...newCustomTerm(trimmed),
          label: label.trim() || trimmed,
          weight: Number.isFinite(parsedWeight) ? Math.min(5, Math.max(0.1, parsedWeight)) : 1,
        },
      ],
    });
    setPhrase('');
    setLabel('');
    setWeight('1');
  }

  function updateTerm(id: string, patch: Partial<(typeof criteria.customTerms)[number]>) {
    update({
      customTerms: criteria.customTerms.map((term) => term.id === id ? { ...term, ...patch } : term),
    });
  }

  function removeTerm(id: string) {
    update({ customTerms: criteria.customTerms.filter((term) => term.id !== id) });
  }

  function updateMarker(id: string, patch: { enabled?: boolean; label?: string; weight?: number }) {
    update({
      markerOverrides: {
        ...criteria.markerOverrides,
        [id]: { ...criteria.markerOverrides[id], ...patch },
      },
    });
  }

  function resetMarker(id: string) {
    const next = { ...criteria.markerOverrides };
    delete next[id];
    update({ markerOverrides: next });
  }

  const filteredMarkers = BUILT_IN_MARKERS.filter((marker) => {
    const query = markerQuery.trim().toLowerCase();
    if (!query) return true;
    return marker.label.toLowerCase().includes(query)
      || marker.pattern.source.toLowerCase().includes(query)
      || marker.id.includes(query);
  });

  function exportSettings() {
    const payload = {
      schema: EXPORT_SCHEMA,
      exportedAt: new Date().toISOString(),
      tool: 'watermark',
      criteria,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'watermark-style-criteria.json';
    anchor.click();
    URL.revokeObjectURL(url);
    showToast?.('Style criteria exported');
  }

  async function importSettings(file: File | undefined) {
    if (!file) return;
    try {
      const payload = JSON.parse(await file.text()) as { criteria?: StyleCriteria } | StyleCriteria;
      storeStyleCriteria('criteria' in payload && payload.criteria ? payload.criteria : payload as StyleCriteria);
      showToast?.('Style criteria imported');
    } catch {
      showToast?.('Could not import style criteria');
    } finally {
      if (importRef.current) importRef.current.value = '';
    }
  }

  return (
    <div className="style-criteria-controls">
      <div className="style-criteria-toggles">
        {STYLE_CRITERION_DEFS.map((definition) => (
          <label className="style-criteria-toggle" key={definition.id}>
            <input
              type="checkbox"
              checked={criteria.enabled[definition.id]}
              onChange={() => toggle(definition.id)}
            />
            <span>
              <strong>{definition.label}</strong>
              <small>{definition.detail}</small>
            </span>
          </label>
        ))}
      </div>

      <div className="style-criteria-numbers">
        <label>
          <span>Em dash threshold</span>
          <input
            type="number"
            min={1}
            max={30}
            value={criteria.emDashThreshold}
            onChange={(event) => update({ emDashThreshold: Number(event.target.value) })}
          />
          <small>Flag when a text contains at least this many em dashes.</small>
        </label>
        <label>
          <span>Em dash weight</span>
          <input
            type="range"
            min={0.1}
            max={3}
            step={0.1}
            value={criteria.emDashWeight}
            onChange={(event) => update({ emDashWeight: Number(event.target.value) })}
          />
          <small>{criteria.emDashWeight.toFixed(1)}× contribution per em dash.</small>
        </label>
        <label>
          <span>Phrase sensitivity</span>
          <input
            type="range"
            min={0.25}
            max={3}
            step={0.05}
            value={criteria.phraseSensitivity}
            onChange={(event) => update({ phraseSensitivity: Number(event.target.value) })}
          />
          <small>{criteria.phraseSensitivity.toFixed(2)}× built-in phrase weight.</small>
        </label>
      </div>

      <div className="style-criteria-builtins">
        <div className="style-criteria-dictionary-head">
          <div>
            <h4>Built-in dictionary</h4>
            <p>
              These are the patterns behind the score. Turn individual entries off,
              rename them for your own vocabulary, or adjust their weight. The regex
              pattern is shown read-only.
            </p>
          </div>
          <span>{filteredMarkers.length}/{BUILT_IN_MARKERS.length}</span>
        </div>

        <label className="style-marker-search">
          <Search size={14} />
          <input
            type="search"
            value={markerQuery}
            onChange={(event) => setMarkerQuery(event.target.value)}
            placeholder="Filter built-in markers..."
          />
        </label>

        <div className="style-builtin-list">
          {filteredMarkers.map((marker) => {
            const override = criteria.markerOverrides[marker.id] ?? {};
            const enabled = override.enabled !== false;
            return (
              <div className={`style-builtin-row ${enabled ? '' : 'disabled'}`} key={marker.id}>
                <label className="style-builtin-enabled">
                  <input
                    type="checkbox"
                    checked={enabled}
                    onChange={(event) => updateMarker(marker.id, { enabled: event.target.checked })}
                  />
                  <span>{marker.label}</span>
                </label>
                <input
                  className="style-term-label"
                  value={override.label ?? marker.label}
                  aria-label={`Label for ${marker.label}`}
                  onChange={(event) => updateMarker(marker.id, { label: event.target.value })}
                />
                <input
                  className="style-term-weight"
                  type="number"
                  min={0.1}
                  max={5}
                  step={0.1}
                  value={override.weight ?? marker.weight}
                  aria-label={`Weight for ${marker.label}`}
                  onChange={(event) => updateMarker(marker.id, { weight: Number(event.target.value) })}
                />
                <code className="style-builtin-pattern" title={marker.pattern.source}>
                  {marker.pattern.source}
                </code>
                <button
                  type="button"
                  className="style-term-remove"
                  onClick={() => resetMarker(marker.id)}
                  aria-label={`Reset ${marker.label}`}
                  title="Reset this entry"
                >
                  <RotateCcw size={13} />
                </button>
              </div>
            );
          })}
        </div>
        {filteredMarkers.length === 0 && (
          <p className="style-criteria-note">No built-in markers match this filter.</p>
        )}
        <p className="style-criteria-note">
          Patterns stay read-only. To add a phrase that is not in the list, use the
          custom dictionary below.
        </p>
      </div>

      <div className="style-criteria-dictionary">
        <div className="style-criteria-dictionary-head">
          <div>
            <h4>Custom dictionary</h4>
            <p>Your own phrases. Matching is literal and case-insensitive; each term has its own weight.</p>
          </div>
          <span>{criteria.customTerms.length}/100</span>
        </div>

        {criteria.customTerms.length > 0 && (
          <div className="style-term-list">
            {criteria.customTerms.map((term) => (
              <div className="style-term" key={term.id}>
                <label className="style-term-enabled">
                  <input
                    type="checkbox"
                    checked={term.enabled}
                    onChange={(event) => updateTerm(term.id, { enabled: event.target.checked })}
                  />
                  <span>{term.phrase}</span>
                </label>
                <input
                  className="style-term-label"
                  value={term.label}
                  aria-label={`Label for ${term.phrase}`}
                  onChange={(event) => updateTerm(term.id, { label: event.target.value })}
                />
                <input
                  className="style-term-weight"
                  type="number"
                  min={0.1}
                  max={5}
                  step={0.1}
                  value={term.weight}
                  aria-label={`Weight for ${term.phrase}`}
                  onChange={(event) => updateTerm(term.id, { weight: Number(event.target.value) })}
                />
                <button type="button" className="style-term-remove" onClick={() => removeTerm(term.id)} aria-label={`Remove ${term.phrase}`}>
                  <Trash2 size={13} />
                </button>
              </div>
            ))}
          </div>
        )}

        <div className="style-term-add">
          <input
            value={phrase}
            onChange={(event) => setPhrase(event.target.value)}
            placeholder="Phrase to watch"
            aria-label="New custom phrase"
          />
          <input
            value={label}
            onChange={(event) => setLabel(event.target.value)}
            placeholder="Label (optional)"
            aria-label="New custom label"
          />
          <input
            className="style-term-weight"
            type="number"
            min={0.1}
            max={5}
            step={0.1}
            value={weight}
            onChange={(event) => setWeight(event.target.value)}
            aria-label="New custom weight"
          />
          <button
            className="action-tactile button-secondary"
            type="button"
            onClick={addTerm}
            disabled={!phrase.trim()}
          >
            <Plus size={14} /> Add
          </button>
        </div>
      </div>

      <div className="style-criteria-actions">
        <button className="action-tactile button-ghost" type="button" onClick={exportSettings}>
          <Download size={14} /> Export settings
        </button>
        <button className="action-tactile button-ghost" type="button" onClick={() => importRef.current?.click()}>
          <Upload size={14} /> Import settings
        </button>
        <input
          ref={importRef}
          className="visually-hidden"
          type="file"
          accept="application/json,.json"
          onChange={(event) => void importSettings(event.target.files?.[0])}
        />
        <button
          className="action-tactile button-ghost"
          type="button"
          onClick={() => { resetStyleCriteria(); showToast?.('Style criteria reset'); }}
        >
          <RotateCcw size={14} /> Reset to defaults
        </button>
      </div>
      <p className="style-criteria-note">
        Settings stay in this browser. Export produces a portable JSON file with the
        versioned criteria object: {EXPORT_SCHEMA}. Import validates and clamps values.
      </p>
      <p className="style-criteria-note">
        Defaults are a starting point, not a standard. These signals do not detect
        vendor watermarks or prove authorship.
      </p>
    </div>
  );
}
