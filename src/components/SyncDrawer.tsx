import { type FormEvent, useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { AlertCircle, Check, Copy, Link2, RefreshCw, Unplug } from 'lucide-react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Drawer,
  DrawerDescription,
  DrawerHeader,
  DrawerPanel,
  DrawerPopup,
  DrawerTitle,
} from '@/components/ui/drawer';
import { Frame, FramePanel } from '@/components/ui/frame';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Separator } from '@/components/ui/separator';
import { useIsMobile } from '@/hooks/use-media-query';
import { cn } from '@/lib/utils';
import appsScriptSource from '../../apps-script/Code.gs?raw';
import type { SyncConfig } from '../types';
import { buildPairingUrl, normalizeAppsScriptUrl, pingSheet } from '../lib/api';

interface SyncDrawerProps {
  open: boolean;
  syncConfig: SyncConfig | null;
  isSyncing: boolean;
  onOpenChange: (open: boolean) => void;
  onConnect: (config: SyncConfig) => Promise<void>;
  onDisconnect: () => void;
  onSyncNow: () => Promise<void>;
  onResetDemo: () => void;
}

export function SyncDrawer({
  open,
  syncConfig,
  isSyncing,
  onOpenChange,
  onConnect,
  onDisconnect,
  onSyncNow,
  onResetDemo,
}: SyncDrawerProps) {
  const isMobile = useIsMobile();

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      position={isMobile ? 'bottom' : 'right'}
    >
      <DrawerPopup
        variant={isMobile ? 'default' : 'inset'}
        showBar={isMobile}
        showCloseButton={!isMobile}
        className={cn(
          isMobile ? '[--drawer-height:min(90dvh,760px)]' : 'sm:max-w-lg',
        )}
      >
        <SyncDrawerContent
          key={`${syncConfig?.endpointUrl ?? 'demo'}:${open ? 'open' : 'closed'}`}
          syncConfig={syncConfig}
          isSyncing={isSyncing}
          onClose={() => onOpenChange(false)}
          onConnect={onConnect}
          onDisconnect={onDisconnect}
          onSyncNow={onSyncNow}
          onResetDemo={onResetDemo}
        />
      </DrawerPopup>
    </Drawer>
  );
}

interface SyncDrawerContentProps {
  syncConfig: SyncConfig | null;
  isSyncing: boolean;
  onClose: () => void;
  onConnect: SyncDrawerProps['onConnect'];
  onDisconnect: SyncDrawerProps['onDisconnect'];
  onSyncNow: SyncDrawerProps['onSyncNow'];
  onResetDemo: SyncDrawerProps['onResetDemo'];
}

function SyncDrawerContent({
  syncConfig,
  isSyncing,
  onClose,
  onConnect,
  onDisconnect,
  onSyncNow,
  onResetDemo,
}: SyncDrawerContentProps) {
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
      color: { dark: '#191816', light: '#ffffff' },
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
    <>
      <DrawerHeader className="gap-1.5">
        <DrawerTitle className="pr-8 text-base font-semibold tracking-[-0.015em]">
          Google Sheets Backend
        </DrawerTitle>
        <DrawerDescription className="text-xs">
          Zero-server Apps Script sync — your Sheet stays private in Drive
        </DrawerDescription>
      </DrawerHeader>

      <DrawerPanel className="space-y-6">
        {syncConfig && (
          <div className="space-y-3">
            <h3 className="text-[11px] font-semibold tracking-[0.04em] text-muted-foreground uppercase">
              Connected Sheet
            </h3>
            <Frame>
              <FramePanel className="space-y-2 p-4">
                <div className="flex items-center justify-between gap-2">
                  <strong className="truncate text-sm font-semibold text-foreground">
                    {syncConfig.sheetTitle || 'Google Sheet'}
                  </strong>
                  <Badge variant="success" size="sm">
                    Live Sync
                  </Badge>
                </div>
                <p className="break-all font-mono text-[11px] text-muted-foreground">
                  {syncConfig.endpointUrl}
                </p>
                {syncConfig.lastSyncedAt && (
                  <p className="text-xs text-muted-foreground">
                    Last synced: {new Date(syncConfig.lastSyncedAt).toLocaleString()}
                  </p>
                )}
              </FramePanel>
            </Frame>

            <div className="flex items-center gap-2">
              <Button
                className="flex-1"
                disabled={isSyncing}
                onClick={() => void onSyncNow()}
              >
                <RefreshCw className={cn('size-3.5', isSyncing && 'animate-spin')} />
                <span>{isSyncing ? 'Syncing…' : 'Sync Now'}</span>
              </Button>
              <Button
                variant="destructive-outline"
                onClick={() => {
                  onDisconnect();
                  setEndpointUrl('');
                  setSecret('');
                }}
              >
                <Unplug className="size-3.5" />
                <span>Disconnect</span>
              </Button>
            </div>

            {qrSvg && (
              <Frame>
                <FramePanel className="flex flex-col items-center gap-3 p-4 text-center">
                  <strong className="text-sm font-semibold text-foreground">
                    Pair iPhone / Mobile PWA
                  </strong>
                  <div
                    className="rounded-xl border bg-white p-2.5 shadow-xs"
                    // Safe: generated locally by qrcode package from user's own config.
                    dangerouslySetInnerHTML={{ __html: qrSvg }}
                  />
                  <p className="max-w-xs text-xs leading-relaxed text-muted-foreground">
                    Scan with iPhone Camera → open in Safari → Share → Add to Home Screen.
                    Credentials stay in the URL hash fragment and are never sent to GitHub.
                  </p>
                  <Button size="sm" variant="outline" onClick={handleCopyPairingLink}>
                    {copiedPair ? <Check className="size-3.5" /> : <Link2 className="size-3.5" />}
                    <span>{copiedPair ? 'Pairing Link Copied' : 'Copy Pairing Link'}</span>
                  </Button>
                </FramePanel>
              </Frame>
            )}
          </div>
        )}

        <form className="space-y-4" onSubmit={handleConnectSubmit}>
          <h3 className="text-[11px] font-semibold tracking-[0.04em] text-muted-foreground uppercase">
            {syncConfig ? 'Update Connection' : 'Connect Your Google Sheet'}
          </h3>

          {error && (
            <Alert variant="error">
              <AlertCircle />
              <AlertDescription className="text-xs text-foreground">{error}</AlertDescription>
            </Alert>
          )}

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="sync-url">Apps Script Web App URL</Label>
            <Input
              id="sync-url"
              type="url"
              className="font-mono"
              required
              value={endpointUrl}
              onChange={(e) => setEndpointUrl(e.target.value)}
              placeholder="https://script.google.com/macros/s/.../exec"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="sync-secret">API Secret</Label>
            <Input
              id="sync-secret"
              type="password"
              className="font-mono"
              required
              value={secret}
              onChange={(e) => setSecret(e.target.value)}
              placeholder="Generated by setupCardLedger()"
            />
          </div>

          <Button
            id="btn-connect-sheet"
            type="submit"
            loading={testing}
            disabled={testing}
            className="w-full border-success bg-success text-white hover:bg-success/90 dark:text-stone-950"
          >
            {testing ? 'Testing Connection…' : 'Test & Connect Sheet'}
          </Button>
        </form>

        <Separator />

        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-[11px] font-semibold tracking-[0.04em] text-muted-foreground uppercase">
              2-Minute Setup Guide
            </h3>
            <Button
              id="btn-copy-apps-script"
              size="xs"
              variant="outline"
              onClick={handleCopyScript}
            >
              {copiedScript ? <Check className="size-3" /> : <Copy className="size-3" />}
              <span>{copiedScript ? 'Copied Code.gs' : 'Copy Code.gs'}</span>
            </Button>
          </div>

          <Frame>
            <FramePanel className="p-4">
              <ol className="list-decimal space-y-2.5 pl-4 text-xs leading-relaxed text-muted-foreground">
                <li>
                  Create a new private Google Sheet in Drive (e.g.{' '}
                  <strong className="font-medium text-foreground">Card Ledger</strong>).
                </li>
                <li>
                  Open <strong className="font-medium text-foreground">Extensions → Apps Script</strong>,
                  replace the default code with{' '}
                  <code className="rounded bg-muted px-1 py-0.5 font-mono text-[11px] text-foreground">
                    Code.gs
                  </code>
                  , and save.
                </li>
                <li>
                  Select{' '}
                  <code className="rounded bg-muted px-1 py-0.5 font-mono text-[11px] text-foreground">
                    setupCardLedger
                  </code>{' '}
                  in the toolbar and click{' '}
                  <strong className="font-medium text-foreground">Run</strong> once. It creates the{' '}
                  <code className="rounded bg-muted px-1 py-0.5 font-mono text-[11px] text-foreground">
                    Cards
                  </code>
                  ,{' '}
                  <code className="rounded bg-muted px-1 py-0.5 font-mono text-[11px] text-foreground">
                    Credits
                  </code>
                  , and{' '}
                  <code className="rounded bg-muted px-1 py-0.5 font-mono text-[11px] text-foreground">
                    Usage_Log
                  </code>{' '}
                  tabs and prints your private{' '}
                  <code className="rounded bg-muted px-1 py-0.5 font-mono text-[11px] text-foreground">
                    API_SECRET
                  </code>{' '}
                  in the Execution Log.
                </li>
                <li>
                  Click{' '}
                  <strong className="font-medium text-foreground">
                    Deploy → New deployment → Web app
                  </strong>
                  . Set <strong className="font-medium text-foreground">Execute as: Me</strong> and{' '}
                  <strong className="font-medium text-foreground">Who has access: Anyone</strong>,
                  then paste the{' '}
                  <code className="rounded bg-muted px-1 py-0.5 font-mono text-[11px] text-foreground">
                    /exec
                  </code>{' '}
                  URL and secret above.
                </li>
              </ol>
            </FramePanel>
          </Frame>
        </div>

        {!syncConfig && (
          <div className="space-y-2.5 pb-1">
            <h3 className="text-[11px] font-semibold tracking-[0.04em] text-muted-foreground uppercase">
              Demo Sandbox
            </h3>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                onResetDemo();
                onClose();
              }}
            >
              Reset Demo Portfolio Data
            </Button>
          </div>
        )}
      </DrawerPanel>
    </>
  );
}
