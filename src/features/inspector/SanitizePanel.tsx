import { useEffect, useState } from 'react';
import { Download, Info, ShieldCheck, ShieldOff } from 'lucide-react';
import {
  MAX_SANITIZE_BYTES,
  canSanitizeSize,
  sanitizeImageFile,
  type ImageFileSanitizeResult,
} from '../../lib/sanitize';
import {
  carrierSizeLabel,
  inspectContainerCarriers,
  type CarrierInventory,
} from '../../lib/containerCarriers';
import { formatBytes } from '../../lib/file';
import type { VerificationResult } from '../../lib/types';

export function SanitizePanel({
  file,
  result,
  showToast,
}: {
  file: File | null;
  result: VerificationResult | null;
  showToast: (message: string) => void;
}) {
  const [preserveOrientation, setPreserveOrientation] = useState(true);
  const [preserveColorProfile, setPreserveColorProfile] = useState(true);
  const [preserveCopyright, setPreserveCopyright] = useState(false);
  const [preserveC2pa, setPreserveC2pa] = useState(false);
  const [running, setRunning] = useState(false);
  const [report, setReport] = useState<ImageFileSanitizeResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [carriers, setCarriers] = useState<CarrierInventory | null>(null);

  useEffect(() => {
    setReport(null);
    setError(null);
    setCarriers(null);
    if (!file || !file.type.startsWith('image/')) return;
    let cancelled = false;
    file.arrayBuffer()
      .then((buffer) => {
        if (!cancelled) setCarriers(inspectContainerCarriers(new Uint8Array(buffer)));
      })
      .catch(() => {
        if (!cancelled) setCarriers(null);
      });
    return () => {
      cancelled = true;
    };
  }, [file]);

  if (!file) {
    return (
      <div className="inspector-tab-content">
        <div className="panel sanitize-panel">
          <p className="sanitize-empty">No file selected. Load an image to create a verified clean copy.</p>
        </div>
      </div>
    );
  }

  const image = file.type.startsWith('image/');
  const tooLarge = !canSanitizeSize(file.size);

  async function handleSanitize() {
    if (!file || !image) return;
    setRunning(true);
    setError(null);
    setReport(null);
    try {
      const next = await sanitizeImageFile(file, {
        preserveOrientation,
        preserveColorProfile,
        preserveCopyright,
        preserveContentCredentials: preserveC2pa,
      });
      setReport(next);
      showToast('Clean copy created and re-scanned');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The clean copy could not be created.');
    } finally {
      setRunning(false);
    }
  }

  function downloadCleanCopy() {
    if (!report) return;
    const url = URL.createObjectURL(report.cleanedFile);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = report.cleanedFile.name;
    anchor.click();
    URL.revokeObjectURL(url);
  }

  const afterC2pa = report
    ? report.afterMetadataTypes.some((type) => /c2pa|content credential/i.test(type)) ||
      report.afterVerification?.status === 'ready'
    : false;
  const afterClean = report ? !afterC2pa && report.afterMetadataTypes.length === 0 : false;

  return (
    <div className="inspector-tab-content">
      <div className="panel sanitize-panel">
        <div className="sanitize-head">
          <div>
            <h2>Sanitize copy &amp; verify</h2>
            <p>
              Remove container metadata and C2PA carriers losslessly, then re-open the result
              and report what remains. The original file is never overwritten.
            </p>
          </div>
          <span className="sanitize-badge"><ShieldCheck size={13} /> lossless</span>
        </div>

        <div className="sanitize-file">
          <div>
            <strong>{file.name}</strong>
            <span>{formatBytes(file.size)} · {file.type || 'unknown type'}</span>
          </div>
          <div className={`sanitize-c2pa ${result?.status === 'ready' ? 'present' : 'absent'}`}>
            {result?.status === 'ready'
              ? `${result.manifestCount} C2PA manifest${result.manifestCount === 1 ? '' : 's'}`
              : 'No C2PA manifest found'}
          </div>
        </div>

        {!image ? (
          <div className="sanitize-warning">
            <Info size={15} />
            <p>
              Lossless file sanitization currently supports raster and SVG images.
              PDF, Office and OpenDocument containers are not rewritten here yet.
            </p>
          </div>
        ) : (
          <>
            <div className="sanitize-carriers">
              <div className="sanitize-carriers-head">
                <span>Container carriers</span>
                <strong>{carriers?.carriers.length ?? 0}</strong>
              </div>
              {carriers?.carriers.length ? (
                <ul>
                  {carriers.carriers.map((carrier) => (
                    <li key={carrier.id}>
                      <span className={`sanitize-carrier-cat ${carrier.category}`}>{carrier.category}</span>
                      <span>{carrier.label}</span>
                      <code>{carrierSizeLabel(carrier)}</code>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="sanitize-muted">
                  {carriers?.note ?? 'No known metadata/C2PA carrier parsed in this container.'}
                </p>
              )}
            </div>

            {tooLarge && (
              <div className="sanitize-error">
                Images larger than {Math.round(MAX_SANITIZE_BYTES / (1024 * 1024))} MB are not
                rewritten in the browser. Reduce the file size or use a desktop tool.
              </div>
            )}

            <div className="sanitize-options">
              <label>
                <input
                  type="checkbox"
                  checked={preserveOrientation}
                  onChange={(e) => setPreserveOrientation(e.target.checked)}
                />
                <span><strong>Preserve orientation</strong><small>Keep the EXIF rotation tag.</small></span>
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={preserveColorProfile}
                  onChange={(e) => setPreserveColorProfile(e.target.checked)}
                />
                <span><strong>Preserve color profile</strong><small>Keep ICC color fidelity.</small></span>
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={preserveCopyright}
                  onChange={(e) => setPreserveCopyright(e.target.checked)}
                />
                <span><strong>Preserve copyright</strong><small>Keep the copyright notice.</small></span>
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={preserveC2pa}
                  onChange={(e) => setPreserveC2pa(e.target.checked)}
                />
                <span><strong>Preserve C2PA</strong><small>Keep Content Credentials; other metadata removal may invalidate them.</small></span>
              </label>
            </div>

            <button
              className="action-tactile button-primary sanitize-run"
              type="button"
              onClick={() => void handleSanitize()}
              disabled={running || tooLarge}
            >
              <ShieldCheck size={15} />
              {running ? 'Sanitizing and re-scanning…' : 'Sanitize copy'}
            </button>

            {error && <div className="sanitize-error">{error}</div>}
          </>
        )}

        {report && (
          <>
            <div className={`sanitize-verdict ${afterClean ? 'clean' : 'residual'}`}>
              {afterClean ? <ShieldCheck size={18} /> : <ShieldOff size={18} />}
              <div>
                <strong>{afterClean ? 'Re-scan reports no metadata carriers' : 'Re-scan found residual carriers'}</strong>
                <span>
                  {afterClean
                    ? 'This covers the deterministic container checks shown below, not pixel or statistical watermarks.'
                    : 'Review the residual metadata and C2PA status before sharing this copy.'}
                </span>
              </div>
            </div>

            <div className="sanitize-grid">
              <div className="sanitize-stat">
                <span>Before SHA-256</span>
                <code>{report.beforeSha256}</code>
              </div>
              <div className="sanitize-stat">
                <span>After SHA-256</span>
                <code>{report.afterSha256}</code>
              </div>
              <div className="sanitize-stat">
                <span>Bytes removed</span>
                <strong>{formatBytes(report.bytesRemoved)}</strong>
              </div>
              <div className="sanitize-stat">
                <span>Output</span>
                <strong>{report.outputFormat.toUpperCase()} · {formatBytes(report.cleanedSize)}</strong>
              </div>
              <div className="sanitize-stat">
                <span>C2PA before</span>
                <strong>{report.beforeVerification?.status === 'ready' ? 'Present' : 'Not found'}</strong>
              </div>
              <div className="sanitize-stat">
                <span>C2PA after</span>
                <strong>{report.afterVerification?.status === 'ready' ? 'Present' : 'Not found'}</strong>
              </div>
            </div>

            <div className="sanitize-lists">
              <div>
                <h3>Removed metadata</h3>
                {report.removedMetadata.length === 0 ? (
                  <p className="sanitize-muted">No carriers were reported removed.</p>
                ) : (
                  <ul>{report.removedMetadata.map((item) => <li key={item}>{item}</li>)}</ul>
                )}
              </div>
              <div>
                <h3>Residual metadata</h3>
                {report.afterMetadataTypes.length === 0 ? (
                  <p className="sanitize-muted">None reported by the re-scan.</p>
                ) : (
                  <ul>{report.afterMetadataTypes.map((item) => <li key={item}>{item}</li>)}</ul>
                )}
              </div>
              <div>
                <h3>Carriers after cleaning</h3>
                {report.afterCarriers.carriers.length === 0 ? (
                  <p className="sanitize-muted">No known carriers parsed after cleaning.</p>
                ) : (
                  <ul>
                    {report.afterCarriers.carriers.map((carrier) => (
                      <li key={carrier.id}>{carrier.label} · {carrierSizeLabel(carrier)}</li>
                    ))}
                  </ul>
                )}
              </div>
            </div>

            <div className="sanitize-warnings">
              {report.warnings.map((warning) => (
                <p key={warning}><Info size={13} /> {warning}</p>
              ))}
            </div>

            <div className="sanitize-actions">
              <button className="action-tactile button-primary" type="button" onClick={downloadCleanCopy}>
                <Download size={15} /> Download clean copy
              </button>
              <span>{report.cleanedFile.name}</span>
            </div>
          </>
        )}

        <p className="sanitize-note">
          This pass cannot remove SynthID, TrustMark, Stable Signature or other pixel/soft-bound
          signals. It also does not verify that a removed manifest was truthful.
        </p>
      </div>
    </div>
  );
}
