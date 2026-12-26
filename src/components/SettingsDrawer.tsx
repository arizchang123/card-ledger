import { type FormEvent, useEffect, useState } from 'react';
import QRCode from 'qrcode';
import {
  AlertCircle,
  Calendar,
  Check,
  Copy,
  Eye,
  EyeOff,
  Link2,
  Monitor,
  Moon,
  QrCode,
  RefreshCw,
  RotateCcw,
  Sun,
  Unplug,
} from 'lucide-react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Frame, FramePanel } from '@/components/ui/frame';
import { Input } from '@/components/ui/input';
import { Kbd, KbdGroup } from '@/components/ui/kbd';
import { Label } from '@/components/ui/label';
import { SegmentedControl, SegmentedControlItem } from '@/components/ui/segmented-control';
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Separator } from '@/components/ui/separator';
import { Tabs, TabsList, TabsTab } from '@/components/ui/tabs';
import { cn } from '@/lib/utils';
import appsScriptSource from '../../apps-script/Code.gs?raw';
import type { PresentationPrefs, SyncConfig, ThemeMode } from '../types';
import { buildPairingUrl, pingSheet, validateAppsScriptUrl } from '../lib/api';
import {
  ResponsiveModal,
  ResponsiveModalDescription,
  ResponsiveModalHeader,
  ResponsiveModalPanel,
  ResponsiveModalPopup,
  ResponsiveModalTitle,
} from './ResponsiveModal';

export type SettingsDrawerTab = 'general' | 'sync';

interface SettingsDrawerProps {
  open: boolean;
  initialTab: SettingsDrawerTab;
  prefs: PresentationPrefs;
  referenceDate: string;
  isSimulatingDate: boolean;
  syncConfig: SyncConfig | null;
  isSyncing: boolean;
  syncError: string | null;
  onOpenChange: (open: boolean) => void;
  onUpdatePrefs: (patch: Partial<PresentationPrefs>) => void;
  onChangeSimulatedDate: (dateIso: string | null) => void;
  onConnect: (config: SyncConfig) => Promise<void>;
  onDisconnect: () => void;
  onSyncNow: () => Promise<void>;
  onResetDemo: () => void;
}

const URGENT_DAY_ITEMS = [
  { value: '5', label: '≤ 5 days' },
  { value: '7', label: '≤ 7 days' },
  { value: '10', label: '≤ 10 days' },
  { value: '14', label: '≤ 14 days' },
  { value: '21', label: '≤ 21 days' },
];

const THEME_ITEMS: { value: ThemeMode; label: string; Icon: typeof Monitor }[] = [
  { value: 'system', label: 'System', Icon: Monitor },
  { value: 'light', label: 'Light', Icon: Sun },
  { value: 'dark', label: 'Dark', Icon: Moon },
];

export function SettingsDrawer({
  open,
  initialTab,
  prefs,
  referenceDate,
  isSimulatingDate,
  syncConfig,
  isSyncing,
  syncError,
  onOpenChange,
  onUpdatePrefs,
  onChangeSimulatedDate,
  onConnect,
  onDisconnect,
  onSyncNow,
  onResetDemo,
}: SettingsDrawerProps) {
  return (
    <ResponsiveModal open={open} onOpenChange={onOpenChange}>
      <ResponsiveModalPopup
        desktopClassName="sm:max-w-[540px] h-[min(84dvh,720px)]"
        mobileClassName="[--drawer-height:min(90dvh,780px)]"
      >
        <SettingsDrawerContent
          key={`${initialTab}:${syncConfig?.endpointUrl ?? 'demo'}:${open ? 'open' : 'closed'}`}
          initialTab={initialTab}
          prefs={prefs}
          referenceDate={referenceDate}
          isSimulatingDate={isSimulatingDate}
          syncConfig={syncConfig}
          isSyncing={isSyncing}
          syncError={syncError}
          onClose={() => onOpenChange(false)}
          onUpdatePrefs={onUpdatePrefs}
          onChangeSimulatedDate={onChangeSimulatedDate}
          onConnect={onConnect}
          onDisconnect={onDisconnect}
          onSyncNow={onSyncNow}
          onResetDemo={onResetDemo}
        />
      </ResponsiveModalPopup>
    </ResponsiveModal>
  );
}

interface SettingsDrawerContentProps {
  initialTab: SettingsDrawerTab;
  prefs: PresentationPrefs;
  referenceDate: string;
  isSimulatingDate: boolean;
  syncConfig: SyncConfig | null;
  isSyncing: boolean;
  syncError: string | null;
  onClose: () => void;
  onUpdatePrefs: SettingsDrawerProps['onUpdatePrefs'];
  onChangeSimulatedDate: SettingsDrawerProps['onChangeSimulatedDate'];
  onConnect: SettingsDrawerProps['onConnect'];
  onDisconnect: SettingsDrawerProps['onDisconnect'];
  onSyncNow: SettingsDrawerProps['onSyncNow'];
  onResetDemo: SettingsDrawerProps['onResetDemo'];
}

function SettingsDrawerContent({
  initialTab,
  prefs,
  referenceDate,
  isSimulatingDate,
  syncConfig,
  isSyncing,
  syncError,
  onClose,
  onUpdatePrefs,
  onChangeSimulatedDate,
  onConnect,
  onDisconnect,
  onSyncNow,
  onResetDemo,
}: SettingsDrawerContentProps) {
  const [tab, setTab] = useState<SettingsDrawerTab>(initialTab);
  const [endpointUrl, setEndpointUrl] = useState(syncConfig?.endpointUrl ?? '');
  // Intentionally leave the secret input empty on open so the live credential is not exposed in form DOM state.
  const [secret, setSecret] = useState('');
  const [testing, setTesting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedScript, setCopiedScript] = useState(false);
  const [copiedPair, setCopiedPair] = useState(false);
  const [showPairingQr, setShowPairingQr] = useState(false);
  const [qrState, setQrState] = useState<{ url: string; dataUrl: string }>({
    url: '',
    dataUrl: '',
  });

  let pairingUrl = '';
  if (syncConfig) {
    try {
      pairingUrl = buildPairingUrl(syncConfig);
    } catch {
      pairingUrl = '';
    }
  }
  const qrDataUrl =
    showPairingQr && pairingUrl && qrState.url === pairingUrl ? qrState.dataUrl : '';

  const statusDotClass = syncError
    ? 'bg-destructive'
    : syncConfig
      ? 'bg-success'
      : 'bg-warning';

  useEffect(() => {
    if (!showPairingQr || !pairingUrl) return;
    let active = true;
    QRCode.toDataURL(pairingUrl, {
      margin: 1,
      width: 170,
      color: { dark: '#191816', light: '#ffffff' },
    })
      .then((dataUrl) => {
        if (active) setQrState({ url: pairingUrl, dataUrl });
      })
      .catch(() => {
        if (active) setQrState({ url: pairingUrl, dataUrl: '' });
      });
    return () => {
      active = false;
    };
  }, [showPairingQr, pairingUrl]);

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
    let validatedUrl: string;
    try {
      validatedUrl = validateAppsScriptUrl(endpointUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      return;
    }

    const trimmedSecret = secret.trim();
    if (!trimmedSecret) {
      setError('Please enter your API Secret.');
      return;
    }

    setTesting(true);
    try {
      const info = await pingSheet({ endpointUrl: validatedUrl, secret: trimmedSecret });
      await onConnect({
        endpointUrl: validatedUrl,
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
      <ResponsiveModalHeader className="gap-1.5 pb-3">
        <ResponsiveModalTitle className="pr-8 text-base font-semibold tracking-[-0.015em]">
          Settings
        </ResponsiveModalTitle>
        <ResponsiveModalDescription className="text-xs">
          Preferences, date preview, and Google Sheets backend
        </ResponsiveModalDescription>

        <div className="pt-2">
          <Tabs
            value={tab}
            onValueChange={(v) => {
              setTab(v as SettingsDrawerTab);
              setShowPairingQr(false);
            }}
            className="w-full"
          >
            <TabsList className="w-full" size="sm">
              <TabsTab id="settings-tab-general" value="general">
                General
              </TabsTab>
              <TabsTab id="settings-tab-sync" value="sync" className="gap-1.5">
                <span
                  className={cn('size-1.5 shrink-0 rounded-full', statusDotClass)}
                  aria-hidden="true"
                />
                <span>Google Sheets</span>
              </TabsTab>
            </TabsList>
          </Tabs>
        </div>
      </ResponsiveModalHeader>

      <ResponsiveModalPanel className="space-y-6">
        {tab === 'general' ? (
          <>
            {/* Appearance */}
            <div className="space-y-2.5">
              <h3 className="text-[11px] font-semibold tracking-[0.04em] text-muted-foreground uppercase">
                Appearance
              </h3>
              <Frame>
                <FramePanel className="space-y-3 p-4">
                  <div className="flex flex-col gap-0.5">
                    <span className="text-sm font-medium text-foreground">Theme</span>
                    <span className="text-xs text-muted-foreground">
                      Match your device setting or pin light / dark mode
                    </span>
                  </div>
                  <SegmentedControl
                    size="sm"
                    role="group"
                    aria-label="Theme preference"
                    className="w-full"
                  >
                    {THEME_ITEMS.map(({ value, label, Icon }) => (
                      <SegmentedControlItem
                        key={value}
                        id={`settings-theme-${value}`}
                        data-checked={prefs.theme === value ? '' : undefined}
                        aria-pressed={prefs.theme === value}
                        onClick={() => onUpdatePrefs({ theme: value })}
                        className="flex-1 text-xs sm:text-sm"
                      >
                        <Icon className="size-3.5" />
                        <span>{label}</span>
                      </SegmentedControlItem>
                    ))}
                  </SegmentedControl>
                </FramePanel>
              </Frame>
            </div>

            {/* Ledger Preferences */}
            <div className="space-y-2.5">
              <h3 className="text-[11px] font-semibold tracking-[0.04em] text-muted-foreground uppercase">
                Ledger Preferences
              </h3>
              <Frame>
                <FramePanel className="divide-y divide-border p-0">
                  <div className="flex flex-wrap items-center justify-between gap-3 p-4">
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <Label
                        htmlFor="select-urgent-days"
                        className="text-sm font-medium text-foreground"
                      >
                        Urgent window
                      </Label>
                      <p className="text-xs text-muted-foreground">
                        Flag credits as expiring soon within this window
                      </p>
                    </div>
                    <Select
                      items={URGENT_DAY_ITEMS}
                      value={String(prefs.urgentDaysThreshold)}
                      onValueChange={(value) => {
                        if (value) onUpdatePrefs({ urgentDaysThreshold: Number(value) });
                      }}
                    >
                      <SelectTrigger id="select-urgent-days" size="sm" className="w-28 min-w-0">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectPopup alignItemWithTrigger={false}>
                        {URGENT_DAY_ITEMS.map((item) => (
                          <SelectItem key={item.value} value={item.value}>
                            {item.label}
                          </SelectItem>
                        ))}
                      </SelectPopup>
                    </Select>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 p-4">
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <span className="text-sm font-medium text-foreground">Valuation lens</span>
                      <p className="text-xs text-muted-foreground">
                        Show issuer face value or your personal % weight
                      </p>
                    </div>
                    <SegmentedControl size="sm" role="group" aria-label="Valuation lens">
                      <SegmentedControlItem
                        id="settings-lens-face"
                        data-checked={prefs.valueMode === 'face' ? '' : undefined}
                        aria-pressed={prefs.valueMode === 'face'}
                        onClick={() => onUpdatePrefs({ valueMode: 'face' })}
                      >
                        Face
                      </SegmentedControlItem>
                      <SegmentedControlItem
                        id="settings-lens-personal"
                        data-checked={prefs.valueMode === 'personal' ? '' : undefined}
                        aria-pressed={prefs.valueMode === 'personal'}
                        onClick={() => onUpdatePrefs({ valueMode: 'personal' })}
                      >
                        My Value
                      </SegmentedControlItem>
                    </SegmentedControl>
                  </div>
                </FramePanel>
              </Frame>
            </div>

            {/* Date Simulator */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-[11px] font-semibold tracking-[0.04em] text-muted-foreground uppercase">
                  Date Preview
                </h3>
                {isSimulatingDate && (
                  <Badge variant="info" size="sm">
                    Active
                  </Badge>
                )}
              </div>
              <Frame>
                <FramePanel className="space-y-3 p-4">
                  <div className="space-y-0.5">
                    <Label
                      htmlFor="input-preview-date"
                      className="flex items-center gap-1.5 text-sm font-medium text-foreground"
                    >
                      <Calendar className="size-3.5 text-muted-foreground" />
                      <span>Preview ledger as of date</span>
                    </Label>
                    <p className="text-xs leading-relaxed text-muted-foreground">
                      Simulate upcoming cycle resets, anniversary windows, or December overrides
                      without modifying logged entries.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Input
                      id="input-preview-date"
                      size="sm"
                      type="date"
                      className="w-44 font-mono text-xs"
                      value={referenceDate}
                      onChange={(e) => onChangeSimulatedDate(e.target.value || null)}
                    />
                    {isSimulatingDate && (
                      <Button
                        id="btn-reset-preview-date"
                        size="sm"
                        variant="outline"
                        onClick={() => onChangeSimulatedDate(null)}
                      >
                        <RotateCcw className="size-3.5" />
                        <span>Reset to today</span>
                      </Button>
                    )}
                  </div>
                </FramePanel>
              </Frame>
            </div>

            {/* Keyboard Shortcuts */}
            <div className="hidden space-y-2.5 sm:block">
              <h3 className="text-[11px] font-semibold tracking-[0.04em] text-muted-foreground uppercase">
                Keyboard Shortcuts
              </h3>
              <Frame>
                <FramePanel className="divide-y divide-border p-0">
                  <div className="flex items-center justify-between px-4 py-2.5 text-xs">
                    <span className="text-muted-foreground">Focus search</span>
                    <Kbd>/</Kbd>
                  </div>
                  <div className="flex items-center justify-between px-4 py-2.5 text-xs">
                    <span className="text-muted-foreground">Sync with Google Sheet</span>
                    <Kbd>R</Kbd>
                  </div>
                  <div className="flex items-center justify-between px-4 py-2.5 text-xs">
                    <span className="text-muted-foreground">Collapse or expand side panel</span>
                    <KbdGroup>
                      <Kbd>⌘</Kbd>
                      <Kbd>B</Kbd>
                    </KbdGroup>
                  </div>
                </FramePanel>
              </Frame>
            </div>

            {/* Demo Sandbox */}
            {!syncConfig && (
              <div className="space-y-2.5 pb-1">
                <h3 className="text-[11px] font-semibold tracking-[0.04em] text-muted-foreground uppercase">
                  Demo Sandbox
                </h3>
                <Frame>
                  <FramePanel className="flex flex-wrap items-center justify-between gap-3 p-4">
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <span className="text-sm font-medium text-foreground">Reset sample data</span>
                      <p className="text-xs text-muted-foreground">
                        Restore the default demo cards, credits, and usage logs
                      </p>
                    </div>
                    <Button
                      id="btn-reset-demo"
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        onResetDemo();
                        onClose();
                      }}
                    >
                      <RotateCcw className="size-3.5" />
                      <span>Reset Demo</span>
                    </Button>
                  </FramePanel>
                </Frame>
              </div>
            )}
          </>
        ) : (
          <>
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
                      <Badge variant={syncError ? 'error' : 'success'} size="sm">
                        {syncError ? 'Sync Error' : 'Live Sync'}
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
                    {syncError && (
                      <p className="text-xs text-destructive-foreground">{syncError}</p>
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
                      setShowPairingQr(false);
                    }}
                  >
                    <Unplug className="size-3.5" />
                    <span>Disconnect</span>
                  </Button>
                </div>

                <p className="text-[11px] leading-relaxed text-muted-foreground">
                  Connection credentials and cached Sheet data stay in this browser&apos;s local
                  storage. Click <strong className="font-medium text-foreground">Disconnect</strong>{' '}
                  on shared devices to clear them.
                </p>

                {pairingUrl && (
                  <Frame>
                    <FramePanel className="flex flex-col items-center gap-3 p-4 text-center">
                      <div className="flex items-center gap-1.5">
                        <QrCode className="size-4 text-muted-foreground" aria-hidden="true" />
                        <strong className="text-sm font-semibold text-foreground">
                          Pair iPhone / Mobile PWA
                        </strong>
                      </div>

                      {showPairingQr ? (
                        <>
                          {qrDataUrl && (
                            <div className="rounded-xl border bg-white p-2.5 shadow-xs">
                              <img
                                src={qrDataUrl}
                                width={170}
                                height={170}
                                alt="QR code to pair Card Ledger on mobile"
                                className="block size-[170px]"
                              />
                            </div>
                          )}
                          <p className="max-w-xs text-xs leading-relaxed text-muted-foreground">
                            Scan with iPhone Camera → open in Safari → Share → Add to Home Screen.
                            Treat this QR code and link like a password: anyone with it can read or
                            edit your Sheet until you rotate{' '}
                            <code className="rounded bg-muted px-1 py-0.5 font-mono text-[11px] text-foreground">
                              API_SECRET
                            </code>
                            .
                          </p>
                          <div className="flex flex-wrap items-center justify-center gap-2">
                            <Button size="sm" variant="outline" onClick={handleCopyPairingLink}>
                              {copiedPair ? (
                                <Check className="size-3.5" />
                              ) : (
                                <Link2 className="size-3.5" />
                              )}
                              <span>
                                {copiedPair ? 'Pairing Link Copied' : 'Copy Pairing Link'}
                              </span>
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => setShowPairingQr(false)}
                            >
                              <EyeOff className="size-3.5" />
                              <span>Hide QR</span>
                            </Button>
                          </div>
                        </>
                      ) : (
                        <>
                          <p className="max-w-xs text-xs leading-relaxed text-muted-foreground">
                            Generates a client-side{' '}
                            <code className="rounded bg-muted px-1 py-0.5 font-mono text-[11px] text-foreground">
                              #pair=
                            </code>{' '}
                            QR code containing your Apps Script URL and API secret (never sent to
                            GitHub). Only reveal on a private screen.
                          </p>
                          <Button
                            id="btn-reveal-pairing-qr"
                            size="sm"
                            variant="outline"
                            onClick={() => setShowPairingQr(true)}
                          >
                            <Eye className="size-3.5" />
                            <span>Reveal Pairing QR Code</span>
                          </Button>
                        </>
                      )}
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
                  autoComplete="off"
                  required
                  value={secret}
                  onChange={(e) => setSecret(e.target.value)}
                  placeholder={
                    syncConfig ? 'Paste current or rotated API secret' : 'Generated by setupCardLedger()'
                  }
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

            <div className="space-y-3 pb-1">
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
                      Open{' '}
                      <strong className="font-medium text-foreground">
                        Extensions → Apps Script
                      </strong>
                      , replace the default code with{' '}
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
                      <strong className="font-medium text-foreground">Run</strong> once. It creates
                      the{' '}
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
                      . Set <strong className="font-medium text-foreground">Execute as: Me</strong>{' '}
                      and{' '}
                      <strong className="font-medium text-foreground">
                        Who has access: Anyone
                      </strong>
                      , then paste the{' '}
                      <code className="rounded bg-muted px-1 py-0.5 font-mono text-[11px] text-foreground">
                        /exec
                      </code>{' '}
                      URL and secret above.
                    </li>
                  </ol>
                </FramePanel>
              </Frame>
            </div>
          </>
        )}
      </ResponsiveModalPanel>
    </>
  );
}
