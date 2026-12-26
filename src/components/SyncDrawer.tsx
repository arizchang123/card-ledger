import { type FormEvent, useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Check, Copy, Link2, RefreshCw, Unplug, X } from 'lucide-react';
import appsScriptSource from '../../apps-script/Code.gs?raw';
import type { SyncConfig } from '../types';
import { buildPairingUrl, normalizeAppsScriptUrl, pingSheet } from '../lib/api';

interface SyncDrawerProps {
  syncConfig: SyncConfig | null;
  isSyncing: boolean;
  onClose: () => void;
  onConnect: (config: SyncConfig) => Promise<void>;
  onDisconnect: () => void;
  onSyncNow: () => Promise<void>;
  onResetDemo: () => void;
}

export function SyncDrawer({
  syncConfig,
  isSyncing,
  onClose,
  onConnect,
  onDisconnect,
  onSyncNow,
  onResetDemo,
}: SyncDrawerProps) {
  const [endpointUrl, setEndpointUrl] = useState(syncConfig?.endpointUrl ?? '');
  const [secret, setSecret] = useState(syncConfig?.secret ?? '');
  const [testing, setTesting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedScript, setCopiedScript] = useState(false);
  const [copiedPair, setCopiedPair] = useState(false);
  const [qrState, setQrState] = useState<{ url: string; svg: string }>({ url: '', svg: '' });

  const pairingUrl = syncConfig ? buildPairingUrl(syncConfig) : '';
  const qrSvg = pairingUrl && qrState.url === pairingUrl ? qrState.svg : '';

  useEffect(() => {
    if (!pairingUrl) return;
    let active = true;
    QRCode.toString(pairingUrl, {
      type: 'svg',
      margin: 1,
      width: 170,
      color: { dark: '#161614', light: '#ffffff' },
    })
      .then((svg) => {
        if (active) setQrState({ url: pairingUrl, svg });
      })
      .catch(() => {
        if (active) setQrState({ url: pairingUrl, svg: '' });
      });
    return () => {
      active = false;
    };
  }, [pairingUrl]);

  async function handleCopyScript() {
    try {
      await navigator.clipboard.writeText(appsScriptSource);
      setCopiedScript(true);
      window.setTimeout(() => setCopiedScript(false), 2200);
    } catch {
      setError('Could not access clipboard. You can copy apps-script/Code.gs directly from GitHub.');
    }
  }

  async function handleCopyPairingLink() {
    if (!pairingUrl) return;
    try {
      await navigator.clipboard.writeText(pairingUrl);
      setCopiedPair(true);
      window.setTimeout(() => setCopiedPair(false), 2200);
    } catch {
      setError('Could not copy pairing link to clipboard.');
    }
  }

  async function handleConnectSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const trimmedUrl = normalizeAppsScriptUrl(endpointUrl);
    const trimmedSecret = secret.trim();
    if (!trimmedUrl || !trimmedSecret) {
      setError('Please enter both your Apps Script Web App URL and API Secret.');
      return;
    }

    setTesting(true);
    try {
      const info = await pingSheet({ endpointUrl: trimmedUrl, secret: trimmedSecret });
      await onConnect({
        endpointUrl: trimmedUrl,
        secret: trimmedSecret,
        sheetTitle: info.sheetTitle,
        lastSyncedAt: new Date().toISOString(),
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setTesting(false);
    }
  }

  return (
    <div
      className="drawer-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Google Sheets sync settings"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="drawer-panel">
        <div className="drawer-header">
          <div>
            <h2 className="drawer-title">Google Sheets Backend</h2>
            <p className="drawer-subtitle">
              Zero-server Apps Script sync — your Sheet stays private in Drive
            </p>
          </div>
          <button
            type="button"
            className="btn btn-icon btn-ghost"
            onClick={onClose}
            aria-label="Close sync drawer"
          >
            <X size={18} />
          </button>
        </div>

        <div className="drawer-body">
          {syncConfig && (
            <div className="form-section">
              <h3 className="form-section-title">Connected Sheet</h3>
              <div className="stat-box" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <strong>{syncConfig.sheetTitle || 'Google Sheet'}</strong>
                  <span className="days-pill done">Live Sync</span>
                </div>
                <span className="field-hint mono" style={{ wordBreak: 'break-all' }}>
                  {syncConfig.endpointUrl}
                </span>
                {syncConfig.lastSyncedAt && (
                  <span className="field-hint">
                    Last synced: {new Date(syncConfig.lastSyncedAt).toLocaleString()}
                  </span>
                )}
              </div>

              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  type="button"
                  className="btn btn-primary"
                  style={{ flex: 1 }}
                  disabled={isSyncing}
                  onClick={() => void onSyncNow()}
                >
                  <RefreshCw size={14} className={isSyncing ? 'spin' : ''} />
                  <span>{isSyncing ? 'Syncing…' : 'Sync Now'}</span>
                </button>
                <button
                  type="button"
                  className="btn btn-danger-ghost"
                  onClick={() => {
                    onDisconnect();
                    setEndpointUrl('');
                    setSecret('');
                  }}
                >
                  <Unplug size={14} />
                  <span>Disconnect</span>
                </button>
              </div>

              {qrSvg && (
                <div className="qr-card">
                  <strong style={{ fontSize: '0.86rem' }}>Pair iPhone / Mobile PWA</strong>
                  <div
                    className="qr-frame"
                    // Safe: generated locally by qrcode package from user's own config.
                    dangerouslySetInnerHTML={{ __html: qrSvg }}
                  />
                  <span className="field-hint">
                    Scan with iPhone Camera → open in Safari → Share → Add to Home Screen.
                    Credentials stay in the URL hash fragment and are never sent to GitHub.
                  </span>
                  <button type="button" className="btn" onClick={handleCopyPairingLink}>
                    {copiedPair ? <Check size={14} /> : <Link2 size={14} />}
                    <span>{copiedPair ? 'Pairing Link Copied' : 'Copy Pairing Link'}</span>
                  </button>
                </div>
              )}
            </div>
          )}

          <form className="form-section" onSubmit={handleConnectSubmit}>
            <h3 className="form-section-title">
              {syncConfig ? 'Update Connection' : 'Connect Your Google Sheet'}
            </h3>

            {error && (
              <div className="inline-banner error" role="alert">
                <span>{error}</span>
              </div>
            )}

            <div className="field">
              <label htmlFor="sync-url">Apps Script Web App URL</label>
              <input
                id="sync-url"
                type="url"
                className="mono"
                required
                value={endpointUrl}
                onChange={(e) => setEndpointUrl(e.target.value)}
                placeholder="https://script.google.com/macros/s/.../exec"
              />
            </div>

            <div className="field">
              <label htmlFor="sync-secret">API Secret</label>
              <input
                id="sync-secret"
                type="password"
                className="mono"
                required
                value={secret}
                onChange={(e) => setSecret(e.target.value)}
                placeholder="Generated by setupCardLedger()"
              />
            </div>

            <button
              id="btn-connect-sheet"
              type="submit"
              className="btn btn-emerald"
              disabled={testing}
            >
              {testing ? 'Testing Connection…' : 'Test & Connect Sheet'}
            </button>
          </form>

          <div className="form-section">
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <h3 className="form-section-title">2-Minute Setup Guide</h3>
              <button
                id="btn-copy-apps-script"
                type="button"
                className="btn"
                onClick={handleCopyScript}
              >
                {copiedScript ? <Check size={14} /> : <Copy size={14} />}
                <span>{copiedScript ? 'Copied Code.gs' : 'Copy Code.gs'}</span>
              </button>
            </div>

            <ol className="setup-steps">
              <li>
                Create a new private Google Sheet in Drive (e.g. <strong>Card Ledger</strong>).
              </li>
              <li>
                Open <strong>Extensions → Apps Script</strong>, replace the default code with{' '}
                <code>Code.gs</code>, and save.
              </li>
              <li>
                Select <code>setupCardLedger</code> in the toolbar and click <strong>Run</strong>{' '}
                once. It creates the <code>Cards</code>, <code>Credits</code>, and{' '}
                <code>Usage_Log</code> tabs and prints your private <code>API_SECRET</code> in the
                Execution Log.
              </li>
              <li>
                Click <strong>Deploy → New deployment → Web app</strong>. Set{' '}
                <strong>Execute as: Me</strong> and <strong>Who has access: Anyone</strong>, then
                paste the <code>/exec</code> URL and secret above.
              </li>
            </ol>
          </div>

          {!syncConfig && (
            <div className="form-section">
              <h3 className="form-section-title">Demo Sandbox</h3>
              <button
                type="button"
                className="btn"
                onClick={() => {
                  onResetDemo();
                  onClose();
                }}
              >
                Reset Demo Portfolio Data
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
