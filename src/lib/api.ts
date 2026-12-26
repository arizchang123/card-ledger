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

const APPS_SCRIPT_EXEC_PATH_RE = /^\/macros\/s\/[A-Za-z0-9_-]{10,}\/exec$/;

export function normalizeAppsScriptUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  // Strip Google multi-login segment (/macros/u/1/s/... -> /macros/s/...) which breaks anonymous CORS.
  return trimmed.replace(/\/macros\/u\/\d+\/s\//, '/macros/s/');
}

/**
 * Normalizes and strictly validates that a sync endpoint points to a Google Apps Script
 * Web App `/exec` deployment over HTTPS, preventing arbitrary-host exfiltration or plaintext HTTP.
 */
export function validateAppsScriptUrl(rawUrl: string): string {
  const normalized = normalizeAppsScriptUrl(rawUrl);
  if (!normalized) {
    throw new Error('Apps Script Web App URL is empty.');
  }
  if (/\/dev(\?|$)/.test(normalized)) {
    throw new Error(
      'You pasted a /dev test URL. Use Deploy -> New deployment -> Web app and copy the /exec URL instead.',
    );
  }
  if (normalized.includes('/a/macros/')) {
    throw new Error(
      'This URL belongs to a Google Workspace domain (/a/macros/...), which often blocks external CORS access. Host the Sheet on a personal Gmail account instead.',
    );
  }

  let parsed: URL;
  try {
    parsed = new URL(normalized);
  } catch {
    throw new Error(
      'Invalid Apps Script Web App URL. Paste the full https://script.google.com/macros/s/.../exec URL.',
    );
  }

  if (parsed.protocol !== 'https:') {
    throw new Error('Apps Script Web App URL must use HTTPS.');
  }
  if (parsed.hostname !== 'script.google.com') {
    throw new Error(
      'Endpoint must be hosted on https://script.google.com/macros/s/.../exec.',
    );
  }
  if (parsed.username || parsed.password) {
    throw new Error('Apps Script Web App URL must not include embedded credentials.');
  }
  if (parsed.search || parsed.hash) {
    throw new Error(
      'Apps Script Web App URL must not include query parameters or hash fragments.',
    );
  }
  if (!APPS_SCRIPT_EXEC_PATH_RE.test(parsed.pathname)) {
    throw new Error(
      'Apps Script Web App URL must match https://script.google.com/macros/s/<deployment-id>/exec.',
    );
  }

  return `${parsed.origin}${parsed.pathname}`;
}

export function formatEndpointSummary(rawUrl: string): string {
  try {
    const parsed = new URL(normalizeAppsScriptUrl(rawUrl));
    const match = /^\/macros\/s\/([A-Za-z0-9_-]+)\/exec$/.exec(parsed.pathname);
    if (match) {
      const id = match[1];
      const shortId = id.length > 18 ? `${id.slice(0, 8)}…${id.slice(-6)}` : id;
      return `${parsed.hostname}/macros/s/${shortId}/exec`;
    }
    return `${parsed.hostname}${parsed.pathname}`;
  } catch {
    return rawUrl;
  }
}

async function postAction<T extends ApiEnvelope>(
  config: Pick<SyncConfig, 'endpointUrl' | 'secret'>,
  action: string,
  payload?: Record<string, unknown>,
): Promise<T> {
  const url = validateAppsScriptUrl(config.endpointUrl);

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), DEFAULT_TIMEOUT_MS);

  try {
    // Pass a plain string body with no custom headers (defaults to text/plain;charset=UTF-8)
    // and credentials: 'omit' so Apps Script handles the request without CORS preflight or multi-login redirects.
    const response = await fetch(url, {
      method: 'POST',
      body: JSON.stringify({
        secret: config.secret.trim(),
        action,
        payload: payload ?? {},
      }),
      redirect: 'follow',
      credentials: 'omit',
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
    if (err instanceof TypeError && /fetch|load failed|network/i.test(err.message)) {
      throw new Error(
        'Network/CORS error ("Failed to fetch"). Open your /exec URL in an Incognito tab: if it asks to sign in, redeploy with "Who has access: Anyone" (not "Anyone with a Google account"); if it shows an error page, save Code.gs and create a New deployment.',
      );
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

interface UpsertCardBundleResponse extends ApiEnvelope {
  card?: Card;
  credits?: Credit[];
}

/**
 * Atomically upserts a card and/or multiple credits in a single Apps Script request.
 * Automatically falls back to sequential `upsert_card` + `upsert_credit` calls if
 * talking to an older deployed Code.gs that does not yet implement `upsert_card_bundle`.
 */
export async function remoteUpsertCardBundle(
  config: Pick<SyncConfig, 'endpointUrl' | 'secret'>,
  card: Card | null,
  credits: Credit[],
): Promise<{ card: Card | null; credits: Credit[] }> {
  try {
    const res = await postAction<UpsertCardBundleResponse>(config, 'upsert_card_bundle', {
      card: card ?? undefined,
      credits,
    });
    return {
      card: res.card ?? card,
      credits: res.credits ?? credits,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (!/Unknown action:\s*upsert_card_bundle/i.test(msg)) {
      throw err;
    }

    // Backwards-compatible fallback for Sheets running v1 Code.gs.
    let savedCard: Card | null = card;
    if (card) {
      savedCard = await remoteUpsertCard(config, card);
    }
    const savedCredits: Credit[] = [];
    for (const cr of credits) {
      savedCredits.push(await remoteUpsertCredit(config, cr));
    }
    return { card: savedCard, credits: savedCredits };
  }
}

function encodeBase64UrlUtf8(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function decodeBase64UrlUtf8(encoded: string): string {
  const b64 = encoded.replace(/-/g, '+').replace(/_/g, '/');
  const padded = b64 + '='.repeat((4 - (b64.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
}

export function hasPairingHash(hash: string): boolean {
  return /(?:^|[#&])pair=/.test(hash || '');
}

/**
 * Encodes pairing config into a URL hash fragment (#pair=...) so it stays purely client-side
 * and is never sent to static hosting logs when transferring setup from desktop to iOS PWA.
 */
export function buildPairingUrl(
  config: Pick<SyncConfig, 'endpointUrl' | 'secret'>,
  baseUrl?: string,
): string {
  const validatedUrl = validateAppsScriptUrl(config.endpointUrl);
  const trimmedSecret = config.secret.trim();
  if (!trimmedSecret) {
    throw new Error('API secret is empty.');
  }
  const payload = JSON.stringify({
    e: validatedUrl,
    s: trimmedSecret,
  });
  const encoded = encodeBase64UrlUtf8(payload);
  const base = baseUrl ?? `${window.location.origin}${window.location.pathname}`;
  return `${base}#pair=${encoded}`;
}

export function extractPairingFromHash(
  hash: string,
): { endpointUrl: string; secret: string } | null {
  const match = /(?:^|[#&])pair=([A-Za-z0-9\-_]+)/.exec(hash || '');
  if (!match) return null;
  try {
    const json = decodeBase64UrlUtf8(match[1]);
    const parsed = JSON.parse(json) as { e?: unknown; s?: unknown };
    if (typeof parsed.e !== 'string' || typeof parsed.s !== 'string') {
      return null;
    }
    const secret = parsed.s.trim();
    if (!secret) return null;
    const endpointUrl = validateAppsScriptUrl(parsed.e);
    return { endpointUrl, secret };
  } catch {
    return null;
  }
}
