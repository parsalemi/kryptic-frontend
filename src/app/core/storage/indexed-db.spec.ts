import { loadKeyPair, publicKeysMatch } from './indexed-db';

const pem = (body: string): string =>
  `-----BEGIN PUBLIC KEY-----\n${body}\n-----END PUBLIC KEY-----`;

describe('publicKeysMatch', () => {
  const body = 'MIIBIjANBgkq\nhkiG9w0BAQEFAAOCAQ8A';

  it('matches identical keys', () => {
    expect(publicKeysMatch(pem(body), pem(body))).toBe(true);
  });

  it('ignores headers, line endings and whitespace', () => {
    const compact = body.replace(/\s/g, '');
    expect(publicKeysMatch(pem(body), compact)).toBe(true);
    expect(publicKeysMatch(pem(body).replace(/\n/g, '\r\n'), pem(body))).toBe(true);
  });

  it('rejects different keys', () => {
    expect(publicKeysMatch(pem(body), pem(`${body}X`))).toBe(false);
  });

  it('rejects missing keys', () => {
    expect(publicKeysMatch('', pem(body))).toBe(false);
    expect(publicKeysMatch(pem(body), null)).toBe(false);
  });
});

describe('loadKeyPair', () => {
  it('returns null when IndexedDB is unavailable', async () => {
    if (typeof indexedDB !== 'undefined') {
      return;
    }
    await expect(loadKeyPair('user-1')).resolves.toBeNull();
  });
});
