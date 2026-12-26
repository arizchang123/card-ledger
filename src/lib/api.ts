import type { Card, Credit, LedgerSnapshot, SyncConfig, UsageLog } from '../types';

interface ApiEnvelope {
  ok: boolean;
  error?: string;
  serverTime?: string;
  sheetTitle?: string;
}

interface PingResponse extends ApiEnvelope {
  counts?: { cards: number; credits: number; usageLogs: number };
}

interface SyncResponse extends ApiEnvelope {
  cards?: Card[];
  credits?: Credit[];
  usageLogs?: UsageLog[];
}

interface LogUsageResponse extends ApiEnvelope {
  log?: UsageLog;
}

interface UpsertCreditResponse extends ApiEnvelope {
  credit?: Credit;
}

interface UpsertCardResponse extends ApiEnvelope {
  card?: Card;
}

const DEFAULT_TIMEOUT_MS = 18_000;

async function postAction<T extends ApiEnvelope>(
  config: Pick<SyncConfig, 'endpointUrl' | 'secret'>,
  action: string,
  payload?: Record<string, unknown>,
): Promise<T> {
  const url = config.endpointUrl.trim();
  if (!url) {
    throw new Error('Apps Script Web App URL is empty.');
  }

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), DEFAULT_TIMEOUT_MS);

  try {
    // Use text/plain to keep this a CORS simple request (Apps Script does not serve OPTIONS preflight).
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'text/plain;charset=utf-8',
      },
      body: JSON.stringify({
        secret: config.secret.trim(),
        action,
        payload: payload ?? {},
      }),
      redirect: 'follow',
      signal: controller.signal,
    });

    if (!response.ok) {
      throw new Error(`Sync request failed (HTTP ${response.status}).`);
    }

    const text = await response.text();
    let parsed: T;
    try {
      parsed = JSON.parse(text) as T;
    } catch {
      throw new Error(
        'Unexpected non-JSON response from Apps Script. Check that the Web App deployment access is set to "Anyone" and the URL ends with /exec.',
      );
    }

    if (!parsed.ok) {
      throw new Error(parsed.error || 'Apps Script returned an error.');
    }
    return parsed;
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new Error('Google Sheets sync timed out. Please try again.');
    }
    throw err;
  } finally {
    window.clearTimeout(timer);
  }
}

export async function pingSheet(
  config: Pick<SyncConfig, 'endpointUrl' | 'secret'>,
): Promise<{ sheetTitle: string; counts: { cards: number; credits: number; usageLogs: number } }> {
  const res = await postAction<PingResponse>(config, 'ping');
  return {
    sheetTitle: res.sheetTitle || 'Google Sheet',
    counts: res.counts ?? { cards: 0, credits: 0, usageLogs: 0 },
  };
}

export async function syncFromSheet(
  config: Pick<SyncConfig, 'endpointUrl' | 'secret'>,
): Promise<LedgerSnapshot> {
  const res = await postAction<SyncResponse>(config, 'sync');
  return {
    cards: res.cards ?? [],
    credits: res.credits ?? [],
    usageLogs: res.usageLogs ?? [],
    updatedAt: res.serverTime || new Date().toISOString(),
    sheetTitle: res.sheetTitle,
  };
}

export async function remoteLogUsage(
  config: Pick<SyncConfig, 'endpointUrl' | 'secret'>,
  log: UsageLog,
): Promise<UsageLog> {
  const res = await postAction<LogUsageResponse>(
    config,
    'log_usage',
    log as unknown as Record<string, unknown>,
  );
  return res.log ?? log;
}

export async function remoteDeleteUsage(
  config: Pick<SyncConfig, 'endpointUrl' | 'secret'>,
  logId: string,
): Promise<void> {
  await postAction<ApiEnvelope>(config, 'delete_usage', { log_id: logId });
}

export async function remoteUpsertCredit(
  config: Pick<SyncConfig, 'endpointUrl' | 'secret'>,
  credit: Credit,
): Promise<Credit> {
  const res = await postAction<UpsertCreditResponse>(
    config,
    'upsert_credit',
    credit as unknown as Record<string, unknown>,
  );
  return res.credit ?? credit;
}

export async function remoteUpsertCard(
  config: Pick<SyncConfig, 'endpointUrl' | 'secret'>,
  card: Card,
): Promise<Card> {
  const res = await postAction<UpsertCardResponse>(
    config,
    'upsert_card',
    card as unknown as Record<string, unknown>,
  );
  return res.card ?? card;
}

/**
 * Encodes pairing config into a URL hash fragment (#pair=...) so it stays purely client-side
 * and is never sent to static hosting logs when transferring setup from desktop to iOS PWA.
 */
export function buildPairingUrl(config: Pick<SyncConfig, 'endpointUrl' | 'secret'>): string {
  const payload = JSON.stringify({
    e: config.endpointUrl.trim(),
    s: config.secret.trim(),
  });
  const encoded = btoa(unescape(encodeURIComponent(payload)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
  const base = `${window.location.origin}${window.location.pathname}`;
  return `${base}#pair=${encoded}`;
}

export function extractPairingFromHash(
  hash: string,
): { endpointUrl: string; secret: string } | null {
  const match = /pair=([A-Za-z0-9\-_]+)/.exec(hash || '');
  if (!match) return null;
  try {
    const b64 = match[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = b64 + '='.repeat((4 - (b64.length % 4)) % 4);
    const json = decodeURIComponent(escape(atob(padded)));
    const parsed = JSON.parse(json) as { e?: string; s?: string };
    if (parsed.e && parsed.s) {
      return { endpointUrl: parsed.e, secret: parsed.s };
    }
    return null;
  } catch {
    return null;
  }
}
