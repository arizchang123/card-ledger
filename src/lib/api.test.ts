import { describe, expect, it } from 'vitest';
import {
  buildPairingUrl,
  extractPairingFromHash,
  formatEndpointSummary,
  hasPairingHash,
  normalizeAppsScriptUrl,
  validateAppsScriptUrl,
} from './api';

const VALID_EXEC_URL =
  'https://script.google.com/macros/s/AKfycbx1234567890abcdefghij_klmnop/exec';
const VALID_MULTI_LOGIN_URL =
  'https://script.google.com/macros/u/2/s/AKfycbx1234567890abcdefghij_klmnop/exec';
const SAMPLE_SECRET = 'a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4';

describe('validateAppsScriptUrl', () => {
  it('accepts valid HTTPS Google Apps Script /exec URLs', () => {
    expect(validateAppsScriptUrl(`  ${VALID_EXEC_URL}  `)).toBe(VALID_EXEC_URL);
  });

  it('normalizes multi-login /macros/u/N/s/ segments before validating', () => {
    expect(normalizeAppsScriptUrl(VALID_MULTI_LOGIN_URL)).toBe(VALID_EXEC_URL);
    expect(validateAppsScriptUrl(VALID_MULTI_LOGIN_URL)).toBe(VALID_EXEC_URL);
  });

  it('rejects plaintext HTTP endpoints', () => {
    expect(() =>
      validateAppsScriptUrl(VALID_EXEC_URL.replace('https://', 'http://')),
    ).toThrow(/HTTPS/i);
  });

  it('rejects arbitrary non-Google hosts to prevent endpoint hijacking', () => {
    expect(() =>
      validateAppsScriptUrl('https://evil.example/macros/s/AKfycbx1234567890/exec'),
    ).toThrow(/script\.google\.com/i);
    expect(() =>
      validateAppsScriptUrl('https://script.google.com.evil.example/macros/s/AKfycbx1234567890/exec'),
    ).toThrow(/script\.google\.com/i);
  });

  it('rejects /dev test URLs and Google Workspace /a/macros/ URLs', () => {
    expect(() =>
      validateAppsScriptUrl('https://script.google.com/macros/s/AKfycbx1234567890/dev'),
    ).toThrow(/\/dev/i);
    expect(() =>
      validateAppsScriptUrl('https://script.google.com/a/macros/company.com/s/AKfycbx1234567890/exec'),
    ).toThrow(/Workspace/i);
  });

  it('rejects query parameters, hash fragments, embedded credentials, and unexpected paths', () => {
    expect(() => validateAppsScriptUrl(`${VALID_EXEC_URL}?secret=abc`)).toThrow(/query/i);
    expect(() => validateAppsScriptUrl(`${VALID_EXEC_URL}#frag`)).toThrow(/hash/i);
    expect(() =>
      validateAppsScriptUrl(
        'https://user:pass@script.google.com/macros/s/AKfycbx1234567890abcdefghij/exec',
      ),
    ).toThrow(/credentials/i);
    expect(() => validateAppsScriptUrl('https://script.google.com/macros/s/short/exec')).toThrow(
      /must match/i,
    );
    expect(() => validateAppsScriptUrl('https://script.google.com/other/path')).toThrow(
      /must match/i,
    );
  });
});

describe('pairing hash encoding & validation', () => {
  it('round-trips a valid pairing config with UTF-8 secrets cleanly', () => {
    const url = buildPairingUrl(
      { endpointUrl: VALID_MULTI_LOGIN_URL, secret: `${SAMPLE_SECRET}_é✓` },
      'https://arizchang123.github.io/card-ledger/',
    );
    expect(url.startsWith('https://arizchang123.github.io/card-ledger/#pair=')).toBe(true);

    const hash = url.slice(url.indexOf('#'));
    expect(hasPairingHash(hash)).toBe(true);
    expect(extractPairingFromHash(hash)).toEqual({
      endpointUrl: VALID_EXEC_URL,
      secret: `${SAMPLE_SECRET}_é✓`,
    });
  });

  it('rejects #pair= payloads targeting non-Apps-Script hosts or plaintext HTTP', () => {
    const encodeRaw = (obj: unknown) => {
      const json = JSON.stringify(obj);
      const b64 = btoa(json).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
      return `#pair=${b64}`;
    };

    const evilHash = encodeRaw({
      e: 'https://attacker.example/collect',
      s: SAMPLE_SECRET,
    });
    expect(hasPairingHash(evilHash)).toBe(true);
    expect(extractPairingFromHash(evilHash)).toBeNull();

    const httpHash = encodeRaw({
      e: VALID_EXEC_URL.replace('https://', 'http://'),
      s: SAMPLE_SECRET,
    });
    expect(extractPairingFromHash(httpHash)).toBeNull();

    const emptySecretHash = encodeRaw({
      e: VALID_EXEC_URL,
      s: '   ',
    });
    expect(extractPairingFromHash(emptySecretHash)).toBeNull();
  });

  it('formats long deployment IDs into compact summaries', () => {
    expect(formatEndpointSummary(VALID_EXEC_URL)).toBe(
      'script.google.com/macros/s/AKfycbx1…klmnop/exec',
    );
  });
});
