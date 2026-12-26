import { useState } from 'react';
import { AlertCircle, AlertTriangle, Link2, ShieldCheck } from 'lucide-react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Frame, FramePanel } from '@/components/ui/frame';
import type { SyncConfig } from '../types';
import { formatEndpointSummary, pingSheet } from '../lib/api';
import {
  ResponsiveModal,
  ResponsiveModalDescription,
  ResponsiveModalFooter,
  ResponsiveModalHeader,
  ResponsiveModalPanel,
  ResponsiveModalPopup,
  ResponsiveModalTitle,
} from './ResponsiveModal';

interface PendingPairing {
  endpointUrl: string;
  secret: string;
}

interface PairingConfirmModalProps {
  pending: PendingPairing | null;
  existingConfig: SyncConfig | null;
  onConfirm: (config: SyncConfig) => Promise<void>;
  onCancel: () => void;
}

export function PairingConfirmModal({
  pending,
  existingConfig,
  onConfirm,
  onCancel,
}: PairingConfirmModalProps) {
  return (
    <ResponsiveModal
      open={Boolean(pending)}
      onOpenChange={(open) => {
        if (!open) onCancel();
      }}
    >
      <ResponsiveModalPopup desktopClassName="sm:max-w-[460px]">
        {pending && (
          <PairingConfirmContent
            key={`${pending.endpointUrl}:${existingConfig?.endpointUrl ?? 'none'}`}
            pending={pending}
            existingConfig={existingConfig}
            onConfirm={onConfirm}
            onCancel={onCancel}
          />
        )}
      </ResponsiveModalPopup>
    </ResponsiveModal>
  );
}

interface PairingConfirmContentProps {
  pending: PendingPairing;
  existingConfig: SyncConfig | null;
  onConfirm: (config: SyncConfig) => Promise<void>;
  onCancel: () => void;
}

function PairingConfirmContent({
  pending,
  existingConfig,
  onConfirm,
  onCancel,
}: PairingConfirmContentProps) {
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isReplacing = Boolean(existingConfig);
  const isSameEndpoint = existingConfig?.endpointUrl === pending.endpointUrl;

  async function handleApprove() {
    setError(null);
    setConnecting(true);
    try {
      const info = await pingSheet(pending);
      await onConfirm({
        endpointUrl: pending.endpointUrl,
        secret: pending.secret,
        sheetTitle: info.sheetTitle,
        lastSyncedAt: new Date().toISOString(),
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setConnecting(false);
    }
  }

  return (
    <>
      <ResponsiveModalHeader className="gap-1.5 pb-3">
        <div className="flex items-center gap-2 pr-8">
          <Link2 className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <ResponsiveModalTitle className="text-base font-semibold tracking-[-0.015em]">
            {isReplacing ? 'Replace Connected Google Sheet?' : 'Connect Paired Google Sheet?'}
          </ResponsiveModalTitle>
        </div>
        <ResponsiveModalDescription className="text-xs">
          Confirm this pairing link came from your own device before syncing your ledger.
        </ResponsiveModalDescription>
      </ResponsiveModalHeader>

      <ResponsiveModalPanel className="space-y-4">
        {isReplacing && (
          <Alert variant="warning">
            <AlertTriangle />
            <AlertDescription className="text-xs leading-relaxed text-foreground">
              {isSameEndpoint ? (
                <>
                  This will update the stored API secret for{' '}
                  <strong className="font-medium">
                    {existingConfig?.sheetTitle || formatEndpointSummary(existingConfig!.endpointUrl)}
                  </strong>{' '}
                  and re-sync.
                </>
              ) : (
                <>
                  You are already connected to{' '}
                  <strong className="font-medium">
                    {existingConfig?.sheetTitle || formatEndpointSummary(existingConfig!.endpointUrl)}
                  </strong>
                  . Confirming will replace that connection and clear its local cache before syncing
                  the new Sheet.
                </>
              )}
            </AlertDescription>
          </Alert>
        )}

        <Frame>
          <FramePanel className="space-y-1.5 p-3.5">
            <div className="flex items-center gap-1.5 text-xs font-medium text-foreground">
              <ShieldCheck className="size-3.5 shrink-0 text-success-foreground" aria-hidden="true" />
              <span>Verified Google Apps Script endpoint</span>
            </div>
            <p className="font-mono text-xs font-medium text-foreground">
              {formatEndpointSummary(pending.endpointUrl)}
            </p>
            <p className="break-all font-mono text-[11px] text-muted-foreground">
              {pending.endpointUrl}
            </p>
          </FramePanel>
        </Frame>

        <p className="text-xs leading-relaxed text-muted-foreground">
          Only continue if you generated this pairing link or QR code yourself. Never open pairing
          links shared by someone else.
        </p>

        {error && (
          <Alert variant="error">
            <AlertCircle />
            <AlertDescription className="text-xs text-foreground">{error}</AlertDescription>
          </Alert>
        )}
      </ResponsiveModalPanel>

      <ResponsiveModalFooter>
        <Button variant="ghost" disabled={connecting} onClick={onCancel}>
          Cancel
        </Button>
        <Button
          id="btn-confirm-pairing"
          loading={connecting}
          disabled={connecting}
          onClick={() => void handleApprove()}
          className="border-success bg-success text-white hover:bg-success/90 dark:text-stone-950"
        >
          {connecting ? 'Connecting…' : isReplacing ? 'Replace & Sync' : 'Connect & Sync'}
        </Button>
      </ResponsiveModalFooter>
    </>
  );
}
