/**
 * Card Ledger — Google Apps Script Backend (Zero-Server JSON API)
 *
 * Setup (takes ~2 minutes):
 * 1. Create a new Google Sheet (e.g. "Card Ledger") in Google Drive.
 * 2. Open Extensions -> Apps Script, delete the starter code, and paste this entire file.
 * 3. Save, select `setupCardLedger` in the function dropdown, and click Run (grant permissions once).
 *    - Creates Cards, Credits, and Usage_Log tabs with headers, dropdown validations, and starter rows.
 *    - Generates a random API_SECRET stored privately in Script Properties and prints it in Execution Log.
 * 4. Click Deploy -> New deployment -> Web app:
 *    - Execute as: Me
 *    - Who has access: Anyone (requests are authenticated by your private API_SECRET in the POST body)
 * 5. Copy the Web App URL and API_SECRET into the Card Ledger app (Connect Sheet drawer).
 *
 * Optional: Add a time-driven trigger on `sendExpiringDigest` (e.g. weekly) for email reminders.
 */

const TAB_CARDS = 'Cards';
const TAB_CREDITS = 'Credits';
const TAB_USAGE_LOG = 'Usage_Log';
const SECRET_PROP_KEY = 'API_SECRET';

const CARD_HEADERS = [
  'card_id',
  'name',
  'short_name',
  'issuer',
  'owner',
  'status',
  'open_date',
  'annual_fee',
  'af_due_month',
  'accent',
  'notes',
  'catalog_id',
];

const CREDIT_HEADERS = [
  'credit_id',
  'card_id',
  'name',
  'category',
  'amount',
  'frequency',
  'reset_basis',
  'interval_years',
  'period_overrides',
  'tracking_mode',
  'personal_value_pct',
  'enrollment_required',
  'effective_from',
  'effective_to',
  'notes',
];

const USAGE_HEADERS = [
  'log_id',
  'credit_id',
  'used_date',
  'period_key',
  'amount_used',
  'personal_value',
  'note',
  'created_at',
];

/** Adds a convenient Card Ledger menu inside Google Sheets. */
function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('Card Ledger')
    .addItem('Initialize Tabs & Generate Secret', 'setupCardLedger')
    .addItem('Show API Secret', 'showApiSecret')
    .addItem('Rotate API Secret', 'rotateApiSecret')
    .addSeparator()
    .addItem('Send Test Expiring Digest Email', 'sendExpiringDigest')
    .addToUi();
}

/**
 * One-click initializer: creates missing tabs, headers, validations, and API_SECRET.
 * Safe to re-run — never overwrites existing data.
 */
function setupCardLedger() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();

  const cardsSheet = ensureTab_(ss, TAB_CARDS, CARD_HEADERS);
  const creditsSheet = ensureTab_(ss, TAB_CREDITS, CREDIT_HEADERS);
  const usageSheet = ensureTab_(ss, TAB_USAGE_LOG, USAGE_HEADERS);

  applyValidations_(cardsSheet, creditsSheet);

  // Seed one minimal example if Cards is completely empty so columns are immediately clear.
  if (cardsSheet.getLastRow() <= 1 && creditsSheet.getLastRow() <= 1) {
    cardsSheet.appendRow([
      'amex-plat',
      'Platinum Card',
      'Amex Plat',
      'American Express',
      '',
      'active',
      '2023-03-15',
      895,
      3,
      '#3F4B5B',
      'Replace or edit from the Cards drawer',
      'amex-platinum',
    ]);
    creditsSheet.appendRow([
      'plat-uber',
      'amex-plat',
      'Uber Cash',
      'Rideshare & Dining',
      15,
      'monthly',
      'calendar',
      '',
      '12=35',
      'track',
      100,
      false,
      '',
      '',
      '$15 Jan-Nov, $35 in December ($200/yr)',
    ]);
  }

  const secret = getOrCreateSecret_(false);
  Logger.log('Card Ledger initialized!');
  Logger.log('Spreadsheet: ' + ss.getName());
  Logger.log('API_SECRET: ' + secret);
  Logger.log('Next: Deploy -> New deployment -> Web app (Execute as: Me, Who has access: Anyone).');

  // Show popup if invoked from Google Sheets UI.
  try {
    SpreadsheetApp.getUi().alert(
      'Card Ledger Initialized',
      'Tabs ready (Cards, Credits, Usage_Log).\n\nYour API_SECRET (stored in Script Properties):\n' +
        secret +
        '\n\nNext step: Extensions -> Apps Script -> Deploy -> New deployment -> Web app.',
      SpreadsheetApp.getUi().ButtonSet.OK,
    );
  } catch (err) {
    // Running from the Apps Script editor; already logged above.
  }

  // Touch usageSheet so linter/IDE doesn't flag unused variable.
  return {
    sheetTitle: ss.getName(),
    tabs: [cardsSheet.getName(), creditsSheet.getName(), usageSheet.getName()],
    secret: secret,
  };
}

function showApiSecret() {
  const secret = getOrCreateSecret_(false);
  Logger.log('API_SECRET: ' + secret);
  try {
    SpreadsheetApp.getUi().alert('Card Ledger API Secret', secret, SpreadsheetApp.getUi().ButtonSet.OK);
  } catch (err) {
    // Editor execution.
  }
}

function rotateApiSecret() {
  const secret = getOrCreateSecret_(true);
  Logger.log('Rotated API_SECRET: ' + secret);
  try {
    SpreadsheetApp.getUi().alert(
      'API Secret Rotated',
      'New API_SECRET:\n' + secret + '\n\nUpdate this secret in your connected Card Ledger devices.',
      SpreadsheetApp.getUi().ButtonSet.OK,
    );
  } catch (err) {
    // Editor execution.
  }
}

/** Health check for browser visits — never exposes Sheet contents. */
function doGet() {
  return jsonResponse_({
    ok: true,
    service: 'Card Ledger Apps Script API',
    hint: 'Connect via POST requests from the Card Ledger web app.',
  });
}

/**
 * Main JSON API endpoint.
 * Frontend posts with Content-Type: text/plain;charset=utf-8 to avoid CORS preflight.
 */
function doPost(e) {
  try {
    if (!e || !e.postData || !e.postData.contents) {
      return jsonResponse_({ ok: false, error: 'Missing request body.' });
    }

    const req = JSON.parse(e.postData.contents);
    const expectedSecret = PropertiesService.getScriptProperties().getProperty(SECRET_PROP_KEY);
    if (!expectedSecret) {
      return jsonResponse_({
        ok: false,
        error: 'API_SECRET is not initialized. Run setupCardLedger() in Apps Script first.',
      });
    }
    if (!constantTimeEqual_(String(req.secret || ''), expectedSecret)) {
      return jsonResponse_({ ok: false, error: 'Unauthorized: invalid API secret.' });
    }

    const action = String(req.action || '');
    const payload = req.payload || {};
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const serverTime = new Date().toISOString();

    if (action === 'ping') {
      const cards = readCards_(ss);
      const credits = readCredits_(ss);
      const usageLogs = readUsageLogs_(ss);
      return jsonResponse_({
        ok: true,
        sheetTitle: ss.getName(),
        serverTime: serverTime,
        counts: {
          cards: cards.length,
          credits: credits.length,
          usageLogs: usageLogs.length,
        },
      });
    }

    if (action === 'sync') {
      return jsonResponse_({
        ok: true,
        sheetTitle: ss.getName(),
        serverTime: serverTime,
        cards: readCards_(ss),
        credits: readCredits_(ss),
        usageLogs: readUsageLogs_(ss),
      });
    }

    // Mutations take a script lock to prevent concurrent row collisions.
    const lock = LockService.getScriptLock();
    lock.waitLock(15000);
    try {
      if (action === 'log_usage') {
        const sheet = ensureTab_(ss, TAB_USAGE_LOG, USAGE_HEADERS);
        const logObj = {
          log_id: String(payload.log_id || 'log_' + Utilities.getUuid().slice(0, 8)),
          credit_id: String(payload.credit_id || ''),
          used_date: String(payload.used_date || formatDateYmd_(new Date())),
          period_key: String(payload.period_key || ''),
          amount_used: Number(payload.amount_used || 0),
          personal_value:
            payload.personal_value === '' || payload.personal_value === undefined || payload.personal_value === null
              ? ''
              : Number(payload.personal_value),
          note: String(payload.note || ''),
          created_at: String(payload.created_at || serverTime),
        };
        if (!logObj.credit_id || !logObj.period_key) {
          return jsonResponse_({ ok: false, error: 'credit_id and period_key are required.' });
        }
        appendRowByHeaders_(sheet, logObj);
        return jsonResponse_({ ok: true, log: logObj, serverTime: serverTime });
      }

      if (action === 'delete_usage') {
        const sheet = ss.getSheetByName(TAB_USAGE_LOG);
        const targetId = String(payload.log_id || '');
        if (!sheet || !targetId) {
          return jsonResponse_({ ok: false, error: 'Missing log_id or Usage_Log tab.' });
        }
        const deleted = deleteRowById_(sheet, 'log_id', targetId);
        return jsonResponse_({ ok: true, deleted: deleted, log_id: targetId, serverTime: serverTime });
      }

      if (action === 'upsert_credit') {
        const sheet = ensureTab_(ss, TAB_CREDITS, CREDIT_HEADERS);
        const creditObj = normalizeCreditPayload_(payload);
        if (!creditObj.credit_id || !creditObj.card_id || !creditObj.name) {
          return jsonResponse_({ ok: false, error: 'credit_id, card_id, and name are required.' });
        }
        upsertRowById_(sheet, 'credit_id', creditObj);
        return jsonResponse_({ ok: true, credit: creditObj, serverTime: serverTime });
      }

      if (action === 'upsert_card') {
        const sheet = ensureTab_(ss, TAB_CARDS, CARD_HEADERS);
        const cardObj = normalizeCardPayload_(payload);
        if (!cardObj.card_id || !cardObj.name) {
          return jsonResponse_({ ok: false, error: 'card_id and name are required.' });
        }
        upsertRowById_(sheet, 'card_id', cardObj);
        return jsonResponse_({ ok: true, card: cardObj, serverTime: serverTime });
      }

      if (action === 'upsert_card_bundle') {
        const cardsSheet = ensureTab_(ss, TAB_CARDS, CARD_HEADERS);
        const creditsSheet = ensureTab_(ss, TAB_CREDITS, CREDIT_HEADERS);
        let savedCard = null;
        if (payload.card) {
          savedCard = normalizeCardPayload_(payload.card);
          if (!savedCard.card_id || !savedCard.name) {
            return jsonResponse_({ ok: false, error: 'card.card_id and card.name are required.' });
          }
          upsertRowById_(cardsSheet, 'card_id', savedCard);
        }

        const rawCredits = Array.isArray(payload.credits) ? payload.credits : [];
        const savedCredits = [];
        for (let i = 0; i < rawCredits.length; i++) {
          const creditObj = normalizeCreditPayload_(rawCredits[i]);
          if (!creditObj.credit_id || !creditObj.card_id || !creditObj.name) {
            return jsonResponse_({
              ok: false,
              error: 'Each credit requires credit_id, card_id, and name.',
            });
          }
          upsertRowById_(creditsSheet, 'credit_id', creditObj);
          savedCredits.push(creditObj);
        }

        return jsonResponse_({
          ok: true,
          card: savedCard,
          credits: savedCredits,
          serverTime: serverTime,
        });
      }

      return jsonResponse_({ ok: false, error: 'Unknown action: ' + action });
    } finally {
      lock.releaseLock();
    }
  } catch (err) {
    return jsonResponse_({
      ok: false,
      error: err && err.message ? err.message : String(err),
    });
  }
}

/**
 * Optional email reminder trigger.
 * Attach via Triggers -> Add Trigger -> sendExpiringDigest -> Time-driven (e.g., weekly).
 */
function sendExpiringDigest() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const cards = readCards_(ss);
  const credits = readCredits_(ss);
  const logs = readUsageLogs_(ss);
  const cardById = {};
  cards.forEach(function (c) {
    cardById[c.card_id] = c;
  });

  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth() + 1;
  const lastDay = new Date(y, m, 0).getDate();
  const daysLeftInMonth = lastDay - now.getDate();

  const lines = [];
  credits.forEach(function (cr) {
    const card = cardById[cr.card_id];
    if (!card || card.status !== 'active' || cr.tracking_mode !== 'track') return;
    if (cr.frequency !== 'monthly') return;

    const periodKey = y + '-' + String(m).padStart(2, '0');
    const allowance = resolveMonthlyAllowance_(cr, m, periodKey);
    const used = logs
      .filter(function (l) {
        return l.credit_id === cr.credit_id && l.period_key === periodKey;
      })
      .reduce(function (sum, l) {
        return sum + (Number(l.amount_used) || 0);
      }, 0);
    const remaining = Math.max(0, allowance - used);
    if (remaining > 0 && daysLeftInMonth <= 10) {
      lines.push(
        '• ' + card.short_name + ' — ' + cr.name + ': $' + remaining.toFixed(2).replace(/\.00$/, '') + ' remaining (' + daysLeftInMonth + 'd left)',
      );
    }
  });

  if (lines.length === 0) {
    Logger.log('No expiring monthly credits within 10 days.');
    return;
  }

  const recipient = Session.getActiveUser().getEmail();
  if (!recipient) return;

  MailApp.sendEmail({
    to: recipient,
    subject: 'Card Ledger: ' + lines.length + ' credit(s) expiring soon',
    body:
      'Unused credits resetting at month end:\n\n' +
      lines.join('\n') +
      '\n\nSheet: ' +
      ss.getUrl(),
  });
}

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

function ensureTab_(ss, name, headers) {
  let sheet = ss.getSheetByName(name);
  if (!sheet) {
    sheet = ss.insertSheet(name);
  }
  if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
    sheet.setFrozenRows(1);
    const headerRange = sheet.getRange(1, 1, 1, headers.length);
    headerRange.setFontWeight('bold');
    headerRange.setBackground('#F3F4F6');
  }
  return sheet;
}

function applyValidations_(cardsSheet, creditsSheet) {
  const statusRule = SpreadsheetApp.newDataValidation()
    .requireValueInList(['active', 'closed', 'downgraded'], true)
    .build();
  cardsSheet.getRange('F2:F200').setDataValidation(statusRule);

  const freqRule = SpreadsheetApp.newDataValidation()
    .requireValueInList(['monthly', 'quarterly', 'semiannual', 'annual', 'multi_year'], true)
    .build();
  const basisRule = SpreadsheetApp.newDataValidation()
    .requireValueInList(['calendar', 'anniversary'], true)
    .build();
  const modeRule = SpreadsheetApp.newDataValidation()
    .requireValueInList(['track', 'autopilot', 'ignore'], true)
    .build();

  creditsSheet.getRange('F2:F500').setDataValidation(freqRule);
  creditsSheet.getRange('G2:G500').setDataValidation(basisRule);
  creditsSheet.getRange('J2:J500').setDataValidation(modeRule);
}

function getOrCreateSecret_(forceRotate) {
  const props = PropertiesService.getScriptProperties();
  const existing = props.getProperty(SECRET_PROP_KEY);
  if (existing && !forceRotate) return existing;
  const generated =
    Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '').slice(0, 12);
  props.setProperty(SECRET_PROP_KEY, generated);
  return generated;
}

function readTable_(sheet) {
  if (!sheet || sheet.getLastRow() < 2) return [];
  const values = sheet.getDataRange().getValues();
  const headers = values[0].map(function (h) {
    return String(h || '').trim();
  });
  const rows = [];
  for (let r = 1; r < values.length; r++) {
    const row = values[r];
    const hasAny = row.some(function (cell) {
      return cell !== '' && cell !== null && cell !== undefined;
    });
    if (!hasAny) continue;
    const obj = {};
    for (let c = 0; c < headers.length; c++) {
      if (!headers[c]) continue;
      obj[headers[c]] = formatCell_(row[c]);
    }
    rows.push(obj);
  }
  return rows;
}

function formatCell_(val) {
  if (val instanceof Date) {
    return formatDateYmd_(val);
  }
  return val;
}

function formatDateYmd_(date) {
  return Utilities.formatDate(date, Session.getScriptTimeZone(), 'yyyy-MM-dd');
}

function readCards_(ss) {
  return readTable_(ss.getSheetByName(TAB_CARDS))
    .filter(function (r) {
      return String(r.card_id || '').trim() !== '';
    })
    .map(function (r) {
      return {
        card_id: String(r.card_id).trim(),
        name: String(r.name || '').trim(),
        short_name: String(r.short_name || r.name || '').trim(),
        issuer: String(r.issuer || '').trim(),
        owner: String(r.owner || '').trim() || undefined,
        status: String(r.status || 'active').trim().toLowerCase(),
        open_date: String(r.open_date || '').trim(),
        annual_fee: Number(r.annual_fee) || 0,
        af_due_month: r.af_due_month ? Number(r.af_due_month) : undefined,
        accent: String(r.accent || '').trim() || undefined,
        notes: String(r.notes || '').trim() || undefined,
        catalog_id: String(r.catalog_id || '').trim() || undefined,
      };
    });
}

function readCredits_(ss) {
  return readTable_(ss.getSheetByName(TAB_CREDITS))
    .filter(function (r) {
      return String(r.credit_id || '').trim() !== '';
    })
    .map(function (r) {
      return {
        credit_id: String(r.credit_id).trim(),
        card_id: String(r.card_id || '').trim(),
        name: String(r.name || '').trim(),
        category: String(r.category || 'General').trim(),
        amount: Number(r.amount) || 0,
        frequency: String(r.frequency || 'monthly').trim().toLowerCase(),
        reset_basis: String(r.reset_basis || 'calendar').trim().toLowerCase(),
        interval_years: r.interval_years ? Number(r.interval_years) : undefined,
        period_overrides: String(r.period_overrides || '').trim() || undefined,
        tracking_mode: String(r.tracking_mode || 'track').trim().toLowerCase(),
        personal_value_pct:
          r.personal_value_pct === '' || r.personal_value_pct === undefined
            ? 100
            : Number(r.personal_value_pct),
        enrollment_required: String(r.enrollment_required).toLowerCase() === 'true',
        effective_from: String(r.effective_from || '').trim() || undefined,
        effective_to: String(r.effective_to || '').trim() || undefined,
        notes: String(r.notes || '').trim() || undefined,
      };
    });
}

function readUsageLogs_(ss) {
  return readTable_(ss.getSheetByName(TAB_USAGE_LOG))
    .filter(function (r) {
      return String(r.log_id || '').trim() !== '';
    })
    .map(function (r) {
      return {
        log_id: String(r.log_id).trim(),
        credit_id: String(r.credit_id || '').trim(),
        used_date: String(r.used_date || '').trim(),
        period_key: String(r.period_key || '').trim(),
        amount_used: Number(r.amount_used) || 0,
        personal_value:
          r.personal_value === '' || r.personal_value === undefined
            ? undefined
            : Number(r.personal_value),
        note: String(r.note || '').trim() || undefined,
        created_at: String(r.created_at || '').trim(),
      };
    });
}

function appendRowByHeaders_(sheet, obj) {
  const headers = sheet
    .getRange(1, 1, 1, sheet.getLastColumn())
    .getValues()[0]
    .map(function (h) {
      return String(h || '').trim();
    });
  const row = headers.map(function (h) {
    return Object.prototype.hasOwnProperty.call(obj, h) && obj[h] !== undefined ? obj[h] : '';
  });
  sheet.appendRow(row);
}

function upsertRowById_(sheet, idColumn, obj) {
  const data = sheet.getDataRange().getValues();
  const headers = data[0].map(function (h) {
    return String(h || '').trim();
  });
  const idIdx = headers.indexOf(idColumn);
  if (idIdx < 0) throw new Error('Column not found: ' + idColumn);

  const targetId = String(obj[idColumn]);
  let foundRow = -1;
  for (let r = 1; r < data.length; r++) {
    if (String(data[r][idIdx]).trim() === targetId) {
      foundRow = r + 1; // 1-indexed
      break;
    }
  }

  if (foundRow === -1) {
    appendRowByHeaders_(sheet, obj);
    return;
  }

  const existingRow = data[foundRow - 1];
  const updatedRow = headers.map(function (h, c) {
    if (Object.prototype.hasOwnProperty.call(obj, h) && obj[h] !== undefined) {
      return obj[h];
    }
    return existingRow[c];
  });
  sheet.getRange(foundRow, 1, 1, headers.length).setValues([updatedRow]);
}

function deleteRowById_(sheet, idColumn, targetId) {
  const data = sheet.getDataRange().getValues();
  if (data.length < 2) return false;
  const headers = data[0].map(function (h) {
    return String(h || '').trim();
  });
  const idIdx = headers.indexOf(idColumn);
  if (idIdx < 0) return false;

  for (let r = data.length - 1; r >= 1; r--) {
    if (String(data[r][idIdx]).trim() === targetId) {
      sheet.deleteRow(r + 1);
      return true;
    }
  }
  return false;
}

function normalizeCreditPayload_(p) {
  return {
    credit_id: String(p.credit_id || '').trim(),
    card_id: String(p.card_id || '').trim(),
    name: String(p.name || '').trim(),
    category: String(p.category || 'General').trim(),
    amount: Number(p.amount) || 0,
    frequency: String(p.frequency || 'monthly').trim().toLowerCase(),
    reset_basis: String(p.reset_basis || 'calendar').trim().toLowerCase(),
    interval_years: p.interval_years ? Number(p.interval_years) : '',
    period_overrides: String(p.period_overrides || '').trim(),
    tracking_mode: String(p.tracking_mode || 'track').trim().toLowerCase(),
    personal_value_pct:
      p.personal_value_pct === undefined || p.personal_value_pct === ''
        ? 100
        : Number(p.personal_value_pct),
    enrollment_required: Boolean(p.enrollment_required),
    effective_from: String(p.effective_from || '').trim(),
    effective_to: String(p.effective_to || '').trim(),
    notes: String(p.notes || '').trim(),
  };
}

function normalizeCardPayload_(p) {
  return {
    card_id: String(p.card_id || '').trim(),
    name: String(p.name || '').trim(),
    short_name: String(p.short_name || p.name || '').trim(),
    issuer: String(p.issuer || '').trim(),
    owner: p.owner !== undefined ? String(p.owner).trim() : undefined,
    status: String(p.status || 'active').trim().toLowerCase(),
    open_date: String(p.open_date || '').trim(),
    annual_fee: Number(p.annual_fee) || 0,
    af_due_month: p.af_due_month ? Number(p.af_due_month) : '',
    accent: String(p.accent || '').trim(),
    notes: String(p.notes || '').trim(),
    catalog_id: String(p.catalog_id || '').trim(),
  };
}

function resolveMonthlyAllowance_(credit, monthNum, periodKey) {
  const raw = String(credit.period_overrides || '').trim();
  if (!raw) return Number(credit.amount) || 0;
  const tokens = raw.split(/[,;\n]+/);
  let slotMatch = null;
  for (let i = 0; i < tokens.length; i++) {
    const parts = tokens[i].split(/[=:]/);
    if (parts.length !== 2) continue;
    const k = parts[0].trim().toUpperCase();
    const v = Number(parts[1].trim().replace(/^\$/, ''));
    if (!isFinite(v)) continue;
    if (k === periodKey.toUpperCase()) return v;
    if (String(Number(k)) === String(monthNum)) slotMatch = v;
  }
  return slotMatch !== null ? slotMatch : Number(credit.amount) || 0;
}

function constantTimeEqual_(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function jsonResponse_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(
    ContentService.MimeType.JSON,
  );
}
