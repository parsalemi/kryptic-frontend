import { EncryptionService } from '../services/encryption.service';
import {
  encryptedFileAad,
  normalizeMimeType,
  parseEncryptedPayload,
  sanitizeFileName,
} from './crypto-file';

describe('crypto-file helpers', () => {
  it('normalizes safe MIME types and falls back to octet-stream', () => {
    expect(normalizeMimeType(' application/PDF; charset=binary ')).toBe('application/pdf');
    expect(normalizeMimeType('image/png')).toBe('image/png');
    expect(normalizeMimeType('not a mime')).toBe('application/octet-stream');
    expect(normalizeMimeType('')).toBe('application/octet-stream');
  });

  it('sanitizes unsafe file names and keeps safe punctuation', () => {
    expect(sanitizeFileName('../secret\\report:v1?.pdf')).toBe('_secret_report_v1_.pdf');
    expect(sanitizeFileName('  ..hidden file.txt  ')).toBe('hidden file.txt');
    expect(sanitizeFileName('\u0000\u0001')).toBe('encrypted-file');
    expect(sanitizeFileName('a'.repeat(220))).toHaveLength(180);
  });

  it('parses a file envelope with camelCase or snake_case metadata', () => {
    const camel = parseEncryptedPayload(
      JSON.stringify({
        type: 'kryptic-encrypted-file',
        version: 1,
        fileName: '../plan.pdf',
        mimeType: 'application/pdf',
        fileSize: 12,
        content: 'Y2lwaGVy',
        sessionKey: 'a2V5',
        iv: 'aXY=',
        authTag: 'dGFn',
      }),
    );
    expect(camel).toEqual({
      kind: 'file',
      content: 'Y2lwaGVy',
      sessionKey: 'a2V5',
      iv: 'aXY=',
      authTag: 'dGFn',
      file: { name: '_plan.pdf', mime: 'application/pdf', size: 12 },
    });

    const snake = parseEncryptedPayload(
      JSON.stringify({
        type: 'kryptic-encrypted-file',
        file_name: 'photo.png',
        mime_type: 'image/png',
        file_size: 4,
        content: 'Y2lwaGVy',
        session_key: 'a2V5',
        iv: 'aXY=',
        auth_tag: 'dGFn',
      }),
    );
    expect(snake?.kind).toBe('file');
    expect(snake?.file).toEqual({
      name: 'photo.png',
      mime: 'image/png',
      size: 4,
    });
    expect(snake?.sessionKey).toBe('a2V5');
    expect(snake?.authTag).toBe('dGFn');
  });

  it('rejects malformed file envelopes and accepts message envelopes', () => {
    const base = {
      type: 'kryptic-encrypted-file',
      fileName: 'a.txt',
      fileSize: 1,
      content: 'Y2lwaGVy',
      sessionKey: 'a2V5',
      iv: 'aXY=',
      authTag: 'dGFn',
    };
    expect(parseEncryptedPayload(JSON.stringify({ ...base, fileName: '' }))).toBeNull();
    expect(parseEncryptedPayload(JSON.stringify({ ...base, fileSize: -1 }))).toBeNull();
    expect(parseEncryptedPayload(JSON.stringify({ ...base, fileSize: 1.5 }))).toBeNull();
    expect(parseEncryptedPayload(JSON.stringify({ ...base, authTag: '' }))).toBeNull();
    expect(parseEncryptedPayload('not json')).toBeNull();

    const message = parseEncryptedPayload(
      JSON.stringify({
        type: 'kryptic-encrypted-message',
        content: 'Y2lwaGVy',
        sessionKey: 'a2V5',
        iv: 'aXY=',
        authTag: 'dGFn',
      }),
    );
    expect(message?.kind).toBe('message');
    expect(message?.file).toBeUndefined();
  });

  it('builds deterministic authenticated metadata', () => {
    const aad = encryptedFileAad({ name: 'a.txt', mime: 'text/plain', size: 3 });
    expect(new TextDecoder().decode(aad)).toBe(
      '{"name":"a.txt","mime":"text/plain","size":3}',
    );
  });
});

describe('EncryptionService file bytes', () => {
  it('round-trips binary data and rejects tampered metadata', async () => {
    const service = new EncryptionService();
    const { publicKeyPem, privateKeyPem } = await service.generateKeyPair();
    const original = new Uint8Array([0, 1, 2, 127, 128, 254, 255, 10, 13]);
    const metadata = { name: 'sample.bin', mime: 'application/octet-stream', size: 9 };
    const aad = encryptedFileAad(metadata);

    const encrypted = await service.encryptBytes(
      original.buffer as ArrayBuffer,
      publicKeyPem,
      aad,
    );
    const decrypted = await service.decryptBytes(
      encrypted.content,
      encrypted.iv,
      encrypted.authTag,
      encrypted.sessionKey,
      privateKeyPem,
      aad,
    );

    expect(new Uint8Array(decrypted)).toEqual(original);

    // Larger files must not overflow argument limits when the tag is appended.
    const large = new Uint8Array(300_000);
    for (let i = 0; i < large.byteLength; i++) {
      large[i] = (i * 31 + 7) & 0xff;
    }
    const largeMeta = { name: 'large.bin', mime: 'application/octet-stream', size: large.byteLength };
    const largeAad = encryptedFileAad(largeMeta);
    const largeEncrypted = await service.encryptBytes(
      large.buffer as ArrayBuffer,
      publicKeyPem,
      largeAad,
    );
    const largeDecrypted = new Uint8Array(
      await service.decryptBytes(
        largeEncrypted.content,
        largeEncrypted.iv,
        largeEncrypted.authTag,
        largeEncrypted.sessionKey,
        privateKeyPem,
        largeAad,
      ),
    );
    let matches = largeDecrypted.byteLength === large.byteLength;
    for (let i = 0; matches && i < large.byteLength; i++) {
      matches = largeDecrypted[i] === large[i];
    }
    expect(matches).toBe(true);

    const tamperedAad = encryptedFileAad({ ...metadata, name: 'other.bin' });
    await expect(
      service.decryptBytes(
        encrypted.content,
        encrypted.iv,
        encrypted.authTag,
        encrypted.sessionKey,
        privateKeyPem,
        tamperedAad,
      ),
    ).rejects.toThrow();
  });
});
