import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Copy, Info, Search, X } from 'lucide-react';
import type { TextItem } from '../../lib/textAnalysis';
import {
  analyzeWriting,
  collectMetricDetail,
  suggestSynonyms,
  type MetricDetail,
  type MetricMatch,
  type PovChoice,
  type PovId,
  type WritingHit,
} from '../../lib/writingAnalysis';

/** Rows rendered at a time in a metric modal; "Show all" removes the cap. */
const PAGE_SIZE = 200;

interface ActiveMetric {
  key: string;
  returnFocus?: HTMLElement | null;
}

const POV_LABELS: Record<PovId, string> = {
  first: 'First person',
  second: 'Second person',
  third: 'Third person',
  mixed: 'Mixed',
  none: 'No pronouns found',
};

const POV_OPTIONS: { value: PovChoice; label: string }[] = [
  { value: 'auto', label: 'Auto-detect' },
  { value: 'first', label: 'First person (I / we)' },
  { value: 'second', label: 'Second person (you)' },
  { value: 'third', label: 'Third person (he / she / they)' },
];

export function WritingPanel({
  item,
  onOptionsChange,
}: {
  item: TextItem;
  onOptionsChange: (options: { writingPov?: PovChoice; writingIgnoreDialogue?: boolean }) => void;
}) {
  const [includeStopWords, setIncludeStopWords] = useState(false);
  const [wordQuery, setWordQuery] = useState('');
  const [activeMetric, setActiveMetric] = useState<ActiveMetric | null>(null);

  const openMetric = (key: string) =>
    setActiveMetric({ key, returnFocus: document.activeElement as HTMLElement | null });

  const analysis = useMemo(
    () => analyzeWriting(item.content, {
      pov: item.writingPov ?? 'auto',
      ignoreDialogue: item.writingIgnoreDialogue !== false,
    }),
    [item.content, item.writingPov, item.writingIgnoreDialogue],
  );

  const filteredWords = useMemo(() => {
    const source = includeStopWords ? analysis.frequencies : analysis.contentFrequencies;
    const query = wordQuery.trim().toLowerCase();
    return (query ? source.filter((entry) => entry.word.includes(query)) : source).slice(0, 200);
  }, [analysis.contentFrequencies, analysis.frequencies, includeStopWords, wordQuery]);

  const clicheCount = analysis.cliches[0]?.count ?? 0;
  const echoPairs = analysis.echoes.reduce((sum, echo) => sum + echo.count, 0);
  const dialoguePercent = Math.round(analysis.dialogue.dialogueRatio * 100);

  return (
    <div className="txt-results writing-panel">
      <div className="writing-head">
        <div>
          <h3>Writing analysis</h3>
          <p>
            POV shifts, tics, clichés, echoes, frequency and figurative-language candidates.
            These are revision prompts, not verdicts.
          </p>
        </div>
        <span className="writing-lexicon-badge" title="Built-in offline lexicons">
          local lexicons
        </span>
      </div>

      <div className="writing-stats">
        <WritingStat label="POV" value={POV_LABELS[analysis.pov.detected]} onClick={() => openMetric('pov')} />
        <WritingStat label="POV anomalies" value={analysis.pov.anomalies.length} tone={analysis.pov.anomalies.length > 0 ? 'warning' : 'ok'} onClick={() => openMetric('pov-anomalies')} />
        <WritingStat label="Word echoes" value={echoPairs} tone={echoPairs > 0 ? 'warning' : 'ok'} onClick={() => openMetric('word-echoes')} />
        <WritingStat label="Not X. Y." value={analysis.notXY.strong} tone={analysis.notXY.strong > 0 ? 'warning' : 'ok'} onClick={() => openMetric('not-xy')} />
        <WritingStat label="Clichés" value={clicheCount} tone={clicheCount > 0 ? 'warning' : 'ok'} onClick={() => openMetric('cliches')} />
        <WritingStat label="Similes" value={analysis.similes.count} onClick={() => openMetric('similes')} />
        <WritingStat label="Metaphor candidates" value={analysis.metaphors.count} onClick={() => openMetric('metaphors')} />
        <WritingStat label="Adverbs" value={`${analysis.adverbs.per1000.toFixed(1)}/1k`} onClick={() => openMetric('adverbs')} />
        <WritingStat label="Dialogue" value={`${dialoguePercent}%`} onClick={() => openMetric('dialogue')} />
      </div>

      {/* POV */}
      <section className="writing-section">
        <div className="writing-section-head">
          <div>
            <h3>Point of view</h3>
            <p>Counts exclude quoted dialogue by default, because dialogue often uses other pronouns.</p>
          </div>
        </div>

        <div className="writing-pov-controls">
          <label>
            <span>Expected POV</span>
            <select
              value={item.writingPov ?? 'auto'}
              onChange={(e) => onOptionsChange({ writingPov: e.target.value as PovChoice })}
            >
              {POV_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>{option.label}</option>
              ))}
            </select>
          </label>
          <label className="writing-check">
            <input
              type="checkbox"
              checked={item.writingIgnoreDialogue !== false}
              onChange={(e) => onOptionsChange({ writingIgnoreDialogue: e.target.checked })}
            />
            <span>Exclude quoted dialogue</span>
          </label>
        </div>

        <div className="writing-pov-counts">
          <span>First {analysis.pov.counts.first}</span>
          <span>Second {analysis.pov.counts.second}</span>
          <span>Third {analysis.pov.counts.third}</span>
          <span>Detected: <strong>{POV_LABELS[analysis.pov.detected]}</strong></span>
        </div>

        {analysis.pov.anomalies.length === 0 ? (
          <p className="writing-empty">
            {analysis.pov.detected === 'mixed'
              ? 'Pronoun use is mixed. Choose a POV above to scan for sentences that leave it.'
              : 'No sentences use a different POV class outside dialogue.'}
          </p>
        ) : (
          <div className="writing-anomalies">
            {analysis.pov.anomalies.slice(0, 10).map((anomaly) => (
              <div className="writing-anomaly" key={`${anomaly.sentenceIndex}-${anomaly.text}`}>
                <div className="writing-anomaly-meta">
                  <span>Sentence {anomaly.sentenceIndex}</span>
                  <span className="writing-anomaly-found">{anomaly.found.map((pov) => POV_LABELS[pov]).join(', ')}</span>
                  <span>expected {POV_LABELS[anomaly.expected]}</span>
                </div>
                <p>{anomaly.text}</p>
              </div>
            ))}
            {analysis.pov.anomalies.length > 10 && (
              <button type="button" className="writing-link" onClick={() => openMetric('pov-anomalies')}>
                View all {analysis.pov.anomalies.length} anomalies
              </button>
            )}
          </div>
        )}
      </section>

      {/* Frequency */}
      <section className="writing-section">
        <div className="writing-section-head">
          <div>
            <h3>Word frequency</h3>
            <p>
              {analysis.uniqueWords.toLocaleString()} unique words ·{' '}
              {analysis.uniqueContentWords.toLocaleString()} content words.
              The table shows the first 200 rows.
            </p>
          </div>
          <button type="button" className="writing-link" onClick={() => openMetric('frequency')}>
            View all {analysis.uniqueWords.toLocaleString()}
          </button>
        </div>

        <div className="writing-frequency-controls">
          <label className="writing-search">
            <Search size={14} />
            <input
              type="search"
              placeholder="Filter words..."
              value={wordQuery}
              onChange={(e) => setWordQuery(e.target.value)}
            />
          </label>
          <label className="writing-check">
            <input
              type="checkbox"
              checked={includeStopWords}
              onChange={(e) => setIncludeStopWords(e.target.checked)}
            />
            <span>Include common words</span>
          </label>
        </div>

        <div className="writing-table-wrap">
          <table className="writing-table">
            <thead>
              <tr>
                <th>Word</th>
                <th>Count</th>
                <th>Per 1k</th>
                <th>Offline alternatives</th>
              </tr>
            </thead>
            <tbody>
              {filteredWords.map((entry) => {
                const suggestions = suggestSynonyms(entry.word).slice(0, 3);
                return (
                  <tr key={entry.word}>
                    <td className="writing-word">{entry.word}</td>
                    <td>{entry.count}</td>
                    <td>{entry.per1000.toFixed(1)}</td>
                    <td>
                      {suggestions.length === 0 ? (
                        <span className="writing-muted">—</span>
                      ) : (
                        <span className="writing-synonyms">
                          {suggestions.map((suggestion) => (
                            <span key={suggestion} className="writing-synonym">{suggestion}</span>
                          ))}
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
              {filteredWords.length === 0 && (
                <tr>
                  <td colSpan={4} className="writing-muted">No words match this filter.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <p className="writing-footnote">
          Synonyms are a small offline list, not a thesaurus. Check register, meaning and repetition before swapping.
        </p>
      </section>

      {/* Tics */}
      <section className="writing-section">
        <div className="writing-section-head">
          <div>
            <h3>Tics &amp; habits</h3>
            <p>Crutches, filters, hedges, intensifiers, emotion telling and reaction clichés.</p>
          </div>
        </div>
        {analysis.tics.length === 0 ? (
          <p className="writing-empty">No matches from the built-in tic lists.</p>
        ) : (
          <div className="writing-hit-grid">
            {analysis.tics.map((entry) => (
              <WritingHitCard key={entry.key} hit={entry} onOpen={() => openMetric(entry.key)} />
            ))}
          </div>
        )}
        <p className="writing-footnote">
          “Not X. Y.” shapes: {analysis.notXY.byShape['sentence-initial']} sentence-initial,{' '}
          {analysis.notXY.byShape['it-is-not']} it-is-not,{' '}
          {analysis.notXY.byShape['not-but']} not-but,{' '}
          {analysis.notXY.byShape['not-dash']} dash,{' '}
          {analysis.notXY.byShape['not-semicolon']} semicolon,{' '}
          {analysis.notXY.byShape['not-after-comma']} comma-not.
          {analysis.notXY.suppressed > 0
            ? ` ${analysis.notXY.suppressed} candidate${analysis.notXY.suppressed === 1 ? '' : 's'} suppressed as idioms.`
            : ' Common idioms such as “not only” and “whether or not” are excluded.'}
        </p>
      </section>

      {/* Constructions */}
      <section className="writing-section">
        <div className="writing-section-head">
          <div>
            <h3>Constructions &amp; frames</h3>
            <p>Abstraction, gloss and sentence-frame habits. Inspect the examples; the counts are prompts.</p>
          </div>
        </div>
        {analysis.constructions.length === 0 ? (
          <p className="writing-empty">No matches from the construction list.</p>
        ) : (
          <div className="writing-hit-grid">
            {analysis.constructions.map((entry) => (
              <WritingHitCard key={entry.key} hit={entry} onOpen={() => openMetric(entry.key)} />
            ))}
          </div>
        )}
      </section>

      {/* Concepts */}
      <section className="writing-section">
        <div className="writing-section-head">
          <div>
            <h3>Object &amp; concept proximity</h3>
            <p>
              Approximate families, per-chapter density, and co-occurrence within{' '}
              {analysis.concepts.window} words. Edit the family map to fit the book.
            </p>
          </div>
        </div>
        {analysis.concepts.families.length === 0 ? (
          <p className="writing-empty">No concept families matched.</p>
        ) : (
          <>
            <div className="writing-table-wrap">
              <table className="writing-table">
                <thead>
                  <tr>
                    <th>Family</th>
                    <th>Count</th>
                    <th>Per 1k</th>
                    <th>Chapters</th>
                    <th>Max gap</th>
                  </tr>
                </thead>
                <tbody>
                  {analysis.concepts.families.slice(0, 12).map((family) => (
                    <tr key={family.id}>
                      <td>{family.label}</td>
                      <td>{family.count}</td>
                      <td>{family.per1000.toFixed(1)}</td>
                      <td>{family.chapters.length}</td>
                      <td>{family.maxGapWords}w</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <h4>Closest pairs</h4>
            <div className="writing-table-wrap">
              <table className="writing-table">
                <thead>
                  <tr>
                    <th>Pair</th>
                    <th>Together</th>
                    <th>Avg. distance</th>
                  </tr>
                </thead>
                <tbody>
                  {analysis.concepts.pairs.slice(0, 10).map((pair) => (
                    <tr key={`${pair.a}-${pair.b}`}>
                      <td>{pair.aLabel} + {pair.bLabel}</td>
                      <td>{pair.count}</td>
                      <td>{pair.averageDistance.toFixed(0)}w</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
        <p className="writing-footnote">
          Concept families are approximate. A word belongs to the first family that lists it.
        </p>
      </section>

      {/* Dialogue */}
      <section className="writing-section">
        <div className="writing-section-head">
          <div>
            <h3>Dialogue habits</h3>
            <p>Quote detection is approximate; it does not parse attributions or speaker changes.</p>
          </div>
        </div>
        <div className="writing-dialogue-stats">
          <WritingStat label="Dialogue share" value={`${dialoguePercent}%`} onClick={() => openMetric('dialogue')} />
          <WritingStat label="Dialogue segments" value={analysis.dialogue.segments} onClick={() => openMetric('dialogue')} />
          <WritingStat label="“said”" value={analysis.dialogue.said} />
          <WritingStat label="Said-bookisms" value={analysis.dialogue.saidBookisms.count} tone={analysis.dialogue.saidBookisms.count > 0 ? 'warning' : 'ok'} onClick={() => openMetric('said-bookisms')} />
          <WritingStat label="Adverb tags" value={analysis.dialogue.adverbTags.count} tone={analysis.dialogue.adverbTags.count > 0 ? 'warning' : 'ok'} onClick={() => openMetric('adverb-tags')} />
        </div>
        {analysis.dialogue.saidBookisms.count > 0 && <WritingHitCard hit={analysis.dialogue.saidBookisms} onOpen={() => openMetric('said-bookisms')} />}
        {analysis.dialogue.adverbTags.count > 0 && <WritingHitCard hit={analysis.dialogue.adverbTags} onOpen={() => openMetric('adverb-tags')} />}
      </section>

      {/* Clichés */}
      <section className="writing-section">
        <div className="writing-section-head">
          <div>
            <h3>Clichés</h3>
            <p>Matched against a built-in list. A deliberate cliché is still a choice; this only counts it.</p>
          </div>
        </div>
        {analysis.cliches.length === 0 ? (
          <p className="writing-empty">No clichés from the built-in list.</p>
        ) : (
          <WritingHitCard hit={analysis.cliches[0]} onOpen={() => openMetric('cliches')} />
        )}
      </section>

      {/* Figurative language */}
      <section className="writing-section">
        <div className="writing-section-head">
          <div>
            <h3>Figurative language candidates</h3>
            <p>Pattern matches for “like a…”, “as … as…”, “as if…”, “was a…”. Grammar is not interpretation.</p>
          </div>
        </div>
        <div className="writing-figurative-grid">
          <button type="button" className="writing-figurative-card writing-figurative-button" onClick={() => openMetric('similes')}>
            <div className="writing-figurative-head">
              <strong>Similes</strong>
              <span>{analysis.similes.count} · view all</span>
            </div>
            <WritingExamples examples={analysis.similes.examples} empty="No simile candidates found." />
          </button>
          <button type="button" className="writing-figurative-card writing-figurative-button" onClick={() => openMetric('metaphors')}>
            <div className="writing-figurative-head">
              <strong>Metaphor candidates</strong>
              <span>{analysis.metaphors.count} · view all</span>
            </div>
            <WritingExamples examples={analysis.metaphors.examples} empty="No metaphor candidates found." />
          </button>
        </div>
      </section>

      {/* Echoes */}
      <section className="writing-section">
        <div className="writing-section-head">
          <div>
            <h3>Word echoes</h3>
            <p>Content words repeated within 75 words. A useful echo is invisible; a distracting one isn’t.</p>
          </div>
        </div>
        {analysis.echoes.length === 0 ? (
          <p className="writing-empty">No nearby content-word echoes found.</p>
        ) : (
          <div className="writing-echo-list">
            {analysis.echoes.slice(0, 12).map((echo) => (
              <button
                type="button"
                className="writing-echo writing-echo-button"
                key={echo.word}
                onClick={() => openMetric(`echo:${echo.word}`)}
              >
                <div className="writing-echo-head">
                  <strong>{echo.word}</strong>
                  <span>{echo.count} close repeat{echo.count === 1 ? '' : 's'} · view all</span>
                </div>
                <div className="writing-echo-examples">
                  {echo.examples.map((example, index) => (
                    <p key={index}>
                      <span>{example.first}</span>
                      <em>→ {example.gap} words →</em>
                      <span>{example.second}</span>
                    </p>
                  ))}
                </div>
              </button>
            ))}
          </div>
        )}
      </section>

      {/* Rhythm */}
      <section className="writing-section">
        <div className="writing-section-head">
          <div>
            <h3>Sentence rhythm &amp; openers</h3>
            <p>{analysis.rhythm.total} sentences · {analysis.rhythm.average} words average · longest {analysis.rhythm.longest}.</p>
          </div>
        </div>
        <div className="writing-rhythm">
          {[
            ['Short (≤10)', analysis.rhythm.short],
            ['Medium (11–20)', analysis.rhythm.medium],
            ['Long (21–35)', analysis.rhythm.long],
            ['Very long (36+)', analysis.rhythm.veryLong],
          ].map(([label, count]) => (
            <div className="writing-bar-row" key={label as string}>
              <span>{label}</span>
              <div className="writing-bar">
                <div style={{ width: `${analysis.rhythm.total > 0 ? (Number(count) / analysis.rhythm.total) * 100 : 0}%` }} />
              </div>
              <strong>{count}</strong>
            </div>
          ))}
        </div>
        <div className="writing-opener-block">
          <span className="writing-label">Repeated sentence openers</span>
          {analysis.repeatedOpeners.length === 0 ? (
            <span className="writing-muted">No opener repeats.</span>
          ) : (
            <div className="writing-chips">
              {analysis.repeatedOpeners.map((opener) => (
                <span className="writing-chip" key={opener.word}>
                  {opener.word} <strong>×{opener.count}</strong>
                </span>
              ))}
            </div>
          )}
          <span className="writing-muted">{analysis.conjunctionStarts} sentence(s) start with And/But/So/Because.</span>
        </div>
      </section>

      {/* Readability & word classes */}
      <section className="writing-section">
        <div className="writing-section-head">
          <div>
            <h3>Readability &amp; word class</h3>
            <p>Syllable counting is a heuristic; names and technical terms can skew all three scores.</p>
          </div>
        </div>
        <div className="writing-dialogue-stats">
          <WritingStat label="Flesch ease" value={analysis.readability.fleschReadingEase.toFixed(1)} />
          <WritingStat label="Flesch–Kincaid" value={`grade ${analysis.readability.fleschKincaidGrade.toFixed(1)}`} />
          <WritingStat label="Gunning Fog" value={analysis.readability.gunningFog.toFixed(1)} />
          <WritingStat label="Adverbs /1k" value={analysis.adverbs.per1000.toFixed(1)} tone={analysis.adverbs.per1000 > 20 ? 'warning' : 'ok'} />
          <WritingStat label="Nominalisations /1k" value={analysis.nominalizations.per1000.toFixed(1)} tone={analysis.nominalizations.per1000 > 30 ? 'warning' : 'ok'} />
        </div>
        <div className="writing-wordclass-grid">
          <div>
            <span className="writing-label">Top adverbs</span>
            <div className="writing-chips">
              {analysis.adverbs.top.length === 0 ? <span className="writing-muted">None found.</span> : analysis.adverbs.top.slice(0, 8).map((entry) => (
                <span className="writing-chip" key={entry.word}>{entry.word} <strong>×{entry.count}</strong></span>
              ))}
            </div>
          </div>
          <div>
            <span className="writing-label">Top nominalisations</span>
            <div className="writing-chips">
              {analysis.nominalizations.top.length === 0 ? <span className="writing-muted">None found.</span> : analysis.nominalizations.top.slice(0, 8).map((entry) => (
                <span className="writing-chip" key={entry.word}>{entry.word} <strong>×{entry.count}</strong></span>
              ))}
            </div>
          </div>
        </div>
      </section>

      <div className="writing-notes">
        <Info size={14} />
        <div>
          {analysis.notes.map((note) => <p key={note}>{note}</p>)}
        </div>
      </div>

      {activeMetric && (
        <MetricModal
          item={item}
          metric={activeMetric}
          onClose={() => setActiveMetric(null)}
        />
      )}
    </div>
  );
}

function WritingStat({
  label,
  value,
  tone = 'neutral',
  onClick,
}: {
  label: string;
  value: string | number;
  tone?: 'neutral' | 'ok' | 'warning';
  onClick?: () => void;
}) {
  const content = (
    <>
      <span>{label}</span>
      <strong>{value}</strong>
      {onClick && <em className="writing-stat-more">View all</em>}
    </>
  );

  if (onClick) {
    return (
      <button
        type="button"
        className={`writing-stat ${tone} writing-stat-button`}
        onClick={onClick}
        title={`Open the full ${label.toLowerCase()} list`}
      >
        {content}
      </button>
    );
  }

  return <div className={`writing-stat ${tone}`}>{content}</div>;
}

function WritingHitCard({ hit, onOpen }: { hit: WritingHit; onOpen?: () => void }) {
  const content = (
    <>
      <div className="writing-hit-head">
        <strong>{hit.label}</strong>
        <span>{hit.count}{onOpen ? ' · view all' : ''}</span>
      </div>
      {hit.examples.length > 0 && (
        <div className="writing-hit-examples">
          {hit.examples.slice(0, 3).map((example, index) => (
            <p key={index}>{example}</p>
          ))}
        </div>
      )}
    </>
  );

  if (onOpen) {
    return (
      <button
        type="button"
        className="writing-hit writing-hit-button"
        onClick={onOpen}
        title={`Open all ${hit.count} matches`}
      >
        {content}
      </button>
    );
  }

  return <div className="writing-hit">{content}</div>;
}

function WritingExamples({ examples, empty }: { examples: string[]; empty: string }) {
  if (examples.length === 0) return <p className="writing-empty">{empty}</p>;
  return (
    <div className="writing-hit-examples">
      {examples.slice(0, 4).map((example, index) => (
        <p key={index}>{example}</p>
      ))}
    </div>
  );
}

function MetricModal({
  item,
  metric,
  onClose,
}: {
  item: TextItem;
  metric: ActiveMetric;
  onClose: () => void;
}) {
  const detail: MetricDetail | null = useMemo(
    () =>
      collectMetricDetail(item.content, metric.key, {
        pov: item.writingPov ?? 'auto',
        ignoreDialogue: item.writingIgnoreDialogue !== false,
      }),
    [item.content, item.writingPov, item.writingIgnoreDialogue, metric.key],
  );
  const [query, setQuery] = useState('');
  const [copyStatus, setCopyStatus] = useState<'idle' | 'done' | 'failed'>('idle');
  const [limit, setLimit] = useState(PAGE_SIZE);
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const previouslyFocused =
      metric.returnFocus ?? (document.activeElement as HTMLElement | null);
    dialogRef.current?.focus();
    return () => previouslyFocused?.focus();
  }, [metric.returnFocus]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  useEffect(() => setLimit(PAGE_SIZE), [query]);

  if (!detail) return null;

  const q = query.trim().toLowerCase();
  const matches: MetricMatch[] = q
    ? detail.matches.filter((match) =>
        `${match.term} ${match.text}`.toLowerCase().includes(q),
      )
    : detail.matches;
  const rows = detail.table
    ? q
      ? detail.table.rows.filter((row) =>
          row.some((cell) => String(cell).toLowerCase().includes(q)),
        )
      : detail.table.rows
    : [];
  const total = detail.table ? detail.table.rows.length : detail.matches.length;
  const shown = detail.table ? rows.length : matches.length;
  const visibleMatches = matches.slice(0, limit);
  const visibleRows = rows.slice(0, limit);
  const hidden = Math.max(0, shown - limit);

  // Copy always uses the full filtered set, even when only a page is on screen.
  const copy = async () => {
    const lines = detail.table
      ? [
          detail.label,
          detail.table.columns.join('\t'),
          ...rows.map((row) => row.join('\t')),
        ]
      : [
          detail.label,
          ...matches.map((match) => `L${match.line}\t${match.term}\t${match.text}`),
        ];
    try {
      if (!navigator.clipboard) throw new Error('Clipboard unavailable');
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopyStatus('done');
    } catch {
      setCopyStatus('failed');
    }
    window.setTimeout(() => setCopyStatus('idle'), 1800);
  };

  return (
    <div
      className="txt-export-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        className="txt-export-dialog writing-modal"
        role="dialog"
        aria-modal="true"
        aria-label={detail.label}
        ref={dialogRef}
        tabIndex={-1}
      >
        <div className="txt-export-head">
          <div>
            <h2>{detail.label}</h2>
            <p>{detail.why}</p>
          </div>
          <button type="button" className="txt-export-close" onClick={onClose} aria-label="Close">
            <X size={16} />
          </button>
        </div>

        <div className="writing-modal-stats">
          {detail.stats.map((stat) => (
            <div className="writing-modal-stat" key={stat.label}>
              <span>{stat.label}</span>
              <strong>{stat.value}</strong>
            </div>
          ))}
        </div>

        <div className="writing-modal-toolbar">
          <label className="writing-search">
            <Search size={14} />
            <input
              type="search"
              placeholder={detail.table ? 'Filter rows...' : 'Filter matches...'}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </label>
          <span className="writing-modal-count">
            {shown.toLocaleString()} of {total.toLocaleString()}
          </span>
          <button
            type="button"
            className="writing-link"
            onClick={copy}
            title="Copy the full filtered list as tab-separated text"
          >
            {copyStatus === 'done' ? (
              <>
                <Check size={14} /> Copied
              </>
            ) : copyStatus === 'failed' ? (
              <>
                <Copy size={14} /> Copy failed
              </>
            ) : (
              <>
                <Copy size={14} /> {q ? `Copy ${shown.toLocaleString()} shown` : 'Copy all'}
              </>
            )}
          </button>
          {hidden > 0 && (
            <>
              <button
                type="button"
                className="writing-link"
                onClick={() => setLimit((current) => current + PAGE_SIZE)}
              >
                Show {Math.min(PAGE_SIZE, hidden).toLocaleString()} more
              </button>
              <button type="button" className="writing-link" onClick={() => setLimit(shown)}>
                Show all {shown.toLocaleString()}
              </button>
            </>
          )}
        </div>

        {detail.table ? (
          <div className="writing-table-wrap writing-modal-table">
            <table className="writing-table">
              <thead>
                <tr>
                  {detail.table.columns.map((column) => (
                    <th key={column}>{column}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {visibleRows.map((row, index) => (
                  <tr key={index}>
                    {row.map((cell, cellIndex) => (
                      <td key={cellIndex}>{cell}</td>
                    ))}
                  </tr>
                ))}
                {rows.length === 0 && (
                  <tr>
                    <td colSpan={detail.table.columns.length} className="writing-muted">
                      No rows match this filter.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="writing-modal-list">
            {visibleMatches.map((match, index) => (
              <div className="writing-modal-match" key={`${match.index}-${index}`}>
                <div className="writing-modal-match-meta">
                  <span className="writing-modal-match-line">L{match.line}</span>
                  <span className="writing-modal-match-term">{match.term}</span>
                </div>
                <p>{match.text}</p>
              </div>
            ))}
            {matches.length === 0 && (
              <p className="writing-empty">
                {q ? 'No matches for this filter.' : 'No matches for this metric.'}
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
