#!/usr/bin/env node
/**
 * Card Ledger — Catalog Integrity, Freshness & Fee Cross-Check Audit Script
 *
 * Usage:
 *   node scripts/audit-catalog.mjs
 *   node scripts/audit-catalog.mjs --max-age-days 60 --check-urls --cross-check-fees --markdown
 *   node scripts/audit-catalog.mjs --out-json /tmp/audit.json
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CATALOG_PATH = path.resolve(__dirname, '../src/data/cardCatalog.json');

const VALID_FREQUENCIES = new Set(['monthly', 'quarterly', 'semiannual', 'annual', 'multi_year']);
const VALID_RESET_BASES = new Set(['calendar', 'anniversary']);
const VALID_MODES = new Set(['track', 'autopilot', 'ignore']);
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function parseArgs(argv) {
  const opts = {
    maxAgeDays: 60,
    checkUrls: false,
    crossCheckFees: false,
    markdown: false,
    outJson: null,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--check-urls') opts.checkUrls = true;
    else if (arg === '--cross-check-fees') opts.crossCheckFees = true;
    else if (arg === '--markdown') opts.markdown = true;
    else if (arg === '--max-age-days' && argv[i + 1]) {
      opts.maxAgeDays = Math.max(1, Number(argv[i + 1]) || 60);
      i += 1;
    } else if (arg === '--out-json' && argv[i + 1]) {
      opts.outJson = argv[i + 1];
      i += 1;
    }
  }
  return opts;
}

function daysBetween(fromIso, toIso) {
  const a = Date.parse(`${fromIso}T00:00:00Z`);
  const b = Date.parse(`${toIso}T00:00:00Z`);
  return Math.round((b - a) / 86_400_000);
}

function normalizeName(str) {
  return String(str || '')
    .toLowerCase()
    .replace(/[®™℠]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

const MAX_FEED_BYTES = 5 * 1024 * 1024;

function hasWhitespaceOrControl(str) {
  for (let i = 0; i < str.length; i += 1) {
    const code = str.charCodeAt(i);
    if (code <= 0x20 || code === 0x7f) return true;
  }
  return false;
}

function stripControlChars(str) {
  let out = '';
  for (let i = 0; i < str.length; i += 1) {
    const code = str.charCodeAt(i);
    out += code < 0x20 || code === 0x7f ? ' ' : str[i];
  }
  return out;
}

function isValidHttpsUrl(raw) {
  if (typeof raw !== 'string' || !raw || hasWhitespaceOrControl(raw)) {
    return false;
  }
  try {
    const parsed = new URL(raw);
    return (
      parsed.protocol === 'https:' &&
      Boolean(parsed.hostname) &&
      !parsed.username &&
      !parsed.password
    );
  } catch {
    return false;
  }
}

/**
 * Strips newlines, control chars, and Markdown/HTML formatting tokens from untrusted
 * external strings before embedding them in automated GitHub Issue bodies.
 */
function sanitizeMarkdownText(raw, maxLen = 80) {
  return stripControlChars(String(raw || ''))
    .replace(/[`[\]()<>!*_#@\\|]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function validateCatalog(catalog, todayIso, maxAgeDays) {
  const errors = [];
  const staleCards = [];
  const expiredCredits = [];
  const expiringSoonCredits = [];

  if (!catalog || typeof catalog !== 'object' || !Array.isArray(catalog.cards)) {
    errors.push('Catalog root must be an object with a `cards` array.');
    return { errors, staleCards, expiredCredits, expiringSoonCredits };
  }

  if (!ISO_DATE_RE.test(String(catalog.lastAudited || ''))) {
    errors.push(`Invalid top-level lastAudited date: ${catalog.lastAudited}`);
  }

  const seenCardIds = new Set();

  for (const card of catalog.cards) {
    const cid = String(card.catalog_id || '');
    if (!cid) {
      errors.push('Card entry missing catalog_id.');
      continue;
    }
    if (seenCardIds.has(cid)) {
      errors.push(`Duplicate catalog_id: ${cid}`);
    }
    seenCardIds.add(cid);

    if (!card.name || !card.short_name || !card.issuer) {
      errors.push(`${cid}: missing name, short_name, or issuer.`);
    }
    if (typeof card.annual_fee !== 'number' || !Number.isFinite(card.annual_fee) || card.annual_fee < 0) {
      errors.push(`${cid}: invalid annual_fee (${card.annual_fee}).`);
    }
    if (!isValidHttpsUrl(card.source_url)) {
      errors.push(`${cid}: source_url must be a valid https:// URL (${card.source_url}).`);
    }
    if (!ISO_DATE_RE.test(String(card.last_verified || ''))) {
      errors.push(`${cid}: invalid last_verified date (${card.last_verified}).`);
    } else {
      const age = daysBetween(card.last_verified, todayIso);
      if (age > maxAgeDays) {
        staleCards.push({
          catalog_id: cid,
          name: card.name,
          issuer: card.issuer,
          last_verified: card.last_verified,
          ageDays: age,
          source_url: card.source_url,
        });
      }
    }

    if (!Array.isArray(card.credits)) {
      errors.push(`${cid}: credits must be an array.`);
      continue;
    }

    const seenTemplates = new Set();
    for (const cr of card.credits) {
      const tid = String(cr.template_id || '');
      if (!tid) {
        errors.push(`${cid}: credit missing template_id.`);
        continue;
      }
      if (seenTemplates.has(tid)) {
        errors.push(`${cid}: duplicate template_id ${tid}.`);
      }
      seenTemplates.add(tid);

      if (!cr.name) errors.push(`${cid}/${tid}: missing name.`);
      if (typeof cr.amount !== 'number' || !Number.isFinite(cr.amount) || cr.amount <= 0) {
        errors.push(`${cid}/${tid}: invalid amount (${cr.amount}).`);
      }
      if (!VALID_FREQUENCIES.has(cr.frequency)) {
        errors.push(`${cid}/${tid}: invalid frequency (${cr.frequency}).`);
      }
      if (!VALID_RESET_BASES.has(cr.reset_basis)) {
        errors.push(`${cid}/${tid}: invalid reset_basis (${cr.reset_basis}).`);
      }
      if (!VALID_MODES.has(cr.default_tracking_mode)) {
        errors.push(`${cid}/${tid}: invalid default_tracking_mode (${cr.default_tracking_mode}).`);
      }
      if (
        typeof cr.default_personal_value_pct !== 'number' ||
        cr.default_personal_value_pct < 0 ||
        cr.default_personal_value_pct > 100
      ) {
        errors.push(`${cid}/${tid}: default_personal_value_pct out of 0..100.`);
      }
      if (cr.effective_from && !ISO_DATE_RE.test(cr.effective_from)) {
        errors.push(`${cid}/${tid}: invalid effective_from (${cr.effective_from}).`);
      }
      if (cr.effective_to) {
        if (!ISO_DATE_RE.test(cr.effective_to)) {
          errors.push(`${cid}/${tid}: invalid effective_to (${cr.effective_to}).`);
        } else {
          const daysUntilEnd = daysBetween(todayIso, cr.effective_to);
          if (daysUntilEnd < 0) {
            expiredCredits.push({
              catalog_id: cid,
              cardName: card.name,
              template_id: tid,
              creditName: cr.name,
              effective_to: cr.effective_to,
            });
          } else if (daysUntilEnd <= 30) {
            expiringSoonCredits.push({
              catalog_id: cid,
              cardName: card.name,
              template_id: tid,
              creditName: cr.name,
              effective_to: cr.effective_to,
              daysUntilEnd,
            });
          }
        }
      }
    }

    for (const ret of card.retired_credits ?? []) {
      if (!ret.template_id || !ret.name || !ISO_DATE_RE.test(String(ret.ended_on || ''))) {
        errors.push(`${cid}: invalid retired_credits entry (${JSON.stringify(ret)}).`);
      }
    }
  }

  return { errors, staleCards, expiredCredits, expiringSoonCredits };
}

async function checkSourceUrls(cards) {
  const brokenUrls = [];
  const uniqueUrls = new Map();
  for (const card of cards) {
    if (!uniqueUrls.has(card.source_url)) {
      uniqueUrls.set(card.source_url, []);
    }
    uniqueUrls.get(card.source_url).push(card.catalog_id);
  }

  for (const [url, cardIds] of uniqueUrls.entries()) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10_000);
    try {
      const res = await fetch(url, {
        method: 'HEAD',
        redirect: 'follow',
        headers: {
          'User-Agent': 'CardLedgerCatalogAudit/1.0 (+https://github.com/arizchang123/card-ledger)',
        },
        signal: controller.signal,
      });
      // Ignore 403/405/429 since issuer WAFs often block headless HEAD requests; flag genuine 404/410/5xx.
      if (res.status === 404 || res.status === 410 || res.status >= 500) {
        brokenUrls.push({ url, status: res.status, cardIds });
      }
    } catch (err) {
      brokenUrls.push({
        url,
        status: err && err.name === 'AbortError' ? 'timeout' : 'network_error',
        cardIds,
      });
    } finally {
      clearTimeout(timer);
    }
  }
  return brokenUrls;
}

async function crossCheckAnnualFees(cards) {
  const feeMismatches = [];
  const feedUrl =
    'https://raw.githubusercontent.com/andenacitelli/credit-card-bonuses-api/main/exports/data.json';

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12_000);
  try {
    const res = await fetch(feedUrl, { signal: controller.signal });
    if (!res.ok) {
      return { feeMismatches, feedChecked: false, feedError: `HTTP ${res.status}` };
    }
    const contentLen = Number(res.headers.get('content-length') || '0');
    if (contentLen > MAX_FEED_BYTES) {
      return { feeMismatches, feedChecked: false, feedError: 'Feed exceeds size limit' };
    }
    const rawText = await res.text();
    if (Buffer.byteLength(rawText, 'utf8') > MAX_FEED_BYTES) {
      return { feeMismatches, feedChecked: false, feedError: 'Feed exceeds size limit' };
    }
    const externalCards = JSON.parse(rawText);
    if (!Array.isArray(externalCards)) {
      return { feeMismatches, feedChecked: false, feedError: 'Unexpected JSON shape' };
    }

    const byName = new Map();
    for (const ext of externalCards) {
      const key = normalizeName(`${ext.issuer || ''} ${ext.name || ''}`);
      if (key) byName.set(key, ext);
      const shortKey = normalizeName(ext.name || '');
      if (shortKey && !byName.has(shortKey)) byName.set(shortKey, ext);
    }

    for (const card of cards) {
      const candidates = [
        normalizeName(`${card.issuer} ${card.name}`),
        normalizeName(card.name),
        ...(card.aliases ?? []).map(normalizeName),
      ];
      let match = null;
      for (const candidate of candidates) {
        if (byName.has(candidate)) {
          match = byName.get(candidate);
          break;
        }
      }
      if (!match || typeof match.annualFee !== 'number') continue;
      if (match.annualFee !== card.annual_fee) {
        feeMismatches.push({
          catalog_id: card.catalog_id,
          name: card.name,
          catalogFee: card.annual_fee,
          externalFee: match.annualFee,
          externalName: sanitizeMarkdownText(match.name),
          source_url: card.source_url,
        });
      }
    }

    return { feeMismatches, feedChecked: true, feedError: null };
  } catch (err) {
    return {
      feeMismatches,
      feedChecked: false,
      feedError: sanitizeMarkdownText(err instanceof Error ? err.message : String(err), 120),
    };
  } finally {
    clearTimeout(timer);
  }
}

function buildMarkdownReport(summary) {
  const lines = [];
  lines.push(`# Card Ledger Catalog Audit (${summary.todayIso})`);
  lines.push('');
  lines.push(
    `- **Catalog Version:** \`${summary.catalogVersion}\` (${summary.cardCount} cards, ${summary.creditCount} credit templates)`,
  );
  lines.push(`- **Freshness threshold:** ${summary.maxAgeDays} days`);
  lines.push(`- **Schema errors:** ${summary.errors.length}`);
  lines.push(`- **Stale cards (>${summary.maxAgeDays}d):** ${summary.staleCards.length}`);
  lines.push(`- **Expired credits to retire:** ${summary.expiredCredits.length}`);
  lines.push(`- **Credits expiring within 30d:** ${summary.expiringSoonCredits.length}`);
  if (summary.urlCheckRan) {
    lines.push(`- **Broken source URLs:** ${summary.brokenUrls.length}`);
  }
  if (summary.feeCheckRan) {
    lines.push(
      `- **External fee cross-check mismatches:** ${summary.feeMismatches.length}${
        summary.feeFeedError ? ` (feed error: ${sanitizeMarkdownText(summary.feeFeedError, 120)})` : ''
      }`,
    );
  }
  lines.push('');

  if (summary.errors.length > 0) {
    lines.push('## Schema Errors');
    for (const err of summary.errors) lines.push(`- [ ] ${err}`);
    lines.push('');
  }

  if (summary.expiredCredits.length > 0) {
    lines.push('## Expired Credits (Move to `retired_credits`)');
    for (const item of summary.expiredCredits) {
      lines.push(
        `- [ ] **${item.cardName}** (\`${item.catalog_id}\`) — ${item.creditName} ended \`${item.effective_to}\``,
      );
    }
    lines.push('');
  }

  if (summary.expiringSoonCredits.length > 0) {
    lines.push('## Credits Expiring Within 30 Days');
    for (const item of summary.expiringSoonCredits) {
      lines.push(
        `- [ ] **${item.cardName}** — ${item.creditName} ends \`${item.effective_to}\` (${item.daysUntilEnd}d left)`,
      );
    }
    lines.push('');
  }

  if (summary.feeMismatches.length > 0) {
    lines.push('## Potential Annual Fee Mismatches (Verify Against Issuer Page)');
    for (const m of summary.feeMismatches) {
      const safeExtName = sanitizeMarkdownText(m.externalName);
      lines.push(
        `- [ ] **${m.name}** (\`${m.catalog_id}\`): catalog \`$${m.catalogFee}\` vs external feed \`$${m.externalFee}\` (${safeExtName}) — [Official page](${m.source_url})`,
      );
    }
    lines.push('');
  }

  if (summary.brokenUrls.length > 0) {
    lines.push('## Broken Issuer Source URLs');
    for (const b of summary.brokenUrls) {
      lines.push(`- [ ] ${b.url} (\`${b.status}\`) — used by ${b.cardIds.join(', ')}`);
    }
    lines.push('');
  }

  if (summary.staleCards.length > 0) {
    lines.push(`## Cards Needing Periodic Re-Verification (>${summary.maxAgeDays}d old)`);
    for (const c of summary.staleCards) {
      lines.push(
        `- [ ] **${c.issuer} ${c.name}** (\`${c.catalog_id}\`) — last verified \`${c.last_verified}\` (${c.ageDays}d ago) — [Verify terms](${c.source_url})`,
      );
    }
    lines.push('');
  }

  if (!summary.hasFindings) {
    lines.push('All catalog cards passed schema, freshness, and verification checks.');
  }

  return lines.join('\n');
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const todayIso = new Date().toISOString().slice(0, 10);
  const raw = fs.readFileSync(CATALOG_PATH, 'utf8');
  const catalog = JSON.parse(raw);

  const { errors, staleCards, expiredCredits, expiringSoonCredits } = validateCatalog(
    catalog,
    todayIso,
    opts.maxAgeDays,
  );

  const brokenUrls = opts.checkUrls ? await checkSourceUrls(catalog.cards ?? []) : [];
  let feeMismatches = [];
  let feeFeedError = null;
  if (opts.crossCheckFees) {
    const feeRes = await crossCheckAnnualFees(catalog.cards ?? []);
    feeMismatches = feeRes.feeMismatches;
    feeFeedError = feeRes.feedError;
  }

  const creditCount = (catalog.cards ?? []).reduce(
    (sum, c) => sum + (Array.isArray(c.credits) ? c.credits.length : 0),
    0,
  );

  const findingCount =
    errors.length +
    staleCards.length +
    expiredCredits.length +
    expiringSoonCredits.length +
    brokenUrls.length +
    feeMismatches.length;

  const summary = {
    todayIso,
    catalogVersion: catalog.catalogVersion,
    cardCount: (catalog.cards ?? []).length,
    creditCount,
    maxAgeDays: opts.maxAgeDays,
    urlCheckRan: opts.checkUrls,
    feeCheckRan: opts.crossCheckFees,
    feeFeedError,
    errors,
    staleCards,
    expiredCredits,
    expiringSoonCredits,
    brokenUrls,
    feeMismatches,
    findingCount,
    hasFindings: findingCount > 0,
  };

  const markdown = buildMarkdownReport(summary);
  if (opts.outJson) {
    fs.writeFileSync(opts.outJson, JSON.stringify({ ...summary, markdown }, null, 2));
  }

  if (opts.markdown) {
    console.log(markdown);
  } else {
    console.log(
      `Catalog audit (${summary.catalogVersion}): ${summary.cardCount} cards, ${summary.creditCount} credits | ` +
        `errors=${errors.length}, stale=${staleCards.length}, expired=${expiredCredits.length}, ` +
        `expiringSoon=${expiringSoonCredits.length}, brokenUrls=${brokenUrls.length}, feeMismatches=${feeMismatches.length}`,
    );
    if (errors.length > 0) {
      for (const e of errors) console.error(`ERROR: ${e}`);
    }
  }

  if (errors.length > 0) {
    process.exit(1);
  }
}

await main();
