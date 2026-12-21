import { Injectable } from '@angular/core';

@Injectable({ providedIn: 'root' })
export class EncryptionService {
  private readonly RSA_ALG: 'RSA-OAEP' = 'RSA-OAEP';
  private readonly RSA_HASH: 'SHA-256' = 'SHA-256';
  private readonly RSA_MODULUS = 4096;
  private readonly AES_ALG: 'AES-GCM' = 'AES-GCM';
  private readonly AES_KEY_SIZE = 256;

  async generateKeyPair(): Promise<{ publicKeyPem: string; privateKeyPem: string }> {
    const keyPair = await crypto.subtle.generateKey(
      {
        name: this.RSA_ALG,
        modulusLength: this.RSA_MODULUS,
        publicExponent: new Uint8Array([1, 0, 1]),
        hash: this.RSA_HASH,
      },
      true,
      ['encrypt', 'decrypt'],
    );
    const publicKeyPem = await this.exportPublicKeyPem(keyPair.publicKey);
    const privateKeyPem = await this.exportPrivateKeyPem(keyPair.privateKey);
    return { publicKeyPem, privateKeyPem };
  }

  async fingerprint(publicKeyPem: string): Promise<string> {
    if (!publicKeyPem) {
      return '';
    }
    try {
      const der = this.pemToArrayBuffer(publicKeyPem, 'PUBLIC KEY');
      const digest = await crypto.subtle.digest('SHA-256', der);
      const hex = Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('')
        .toUpperCase();
      return hex.match(/.{1,4}/g)?.join(' ') ?? hex;
    } catch {
      return '';
    }
  }

  async importPublicKey(pem: string): Promise<CryptoKey> {
    const spki = this.pemToArrayBuffer(pem, 'PUBLIC KEY');
    return crypto.subtle.importKey(
      'spki',
      spki,
      { name: this.RSA_ALG, hash: this.RSA_HASH } as RsaOaepParams,
      true,
      ['encrypt'],
    );
  }

  async importPrivateKey(pem: string): Promise<CryptoKey> {
    const pkcs8 = this.pemToArrayBuffer(pem, 'PRIVATE KEY');
    return crypto.subtle.importKey(
      'pkcs8',
      pkcs8,
      { name: this.RSA_ALG, hash: this.RSA_HASH } as RsaOaepParams,
      true,
      ['decrypt'],
    );
  }

  async derivePublicKeyPem(privateKeyPem: string): Promise<string> {
    const pkcs8 = this.pemToArrayBuffer(privateKeyPem, 'PRIVATE KEY');
    const privateKey = await crypto.subtle.importKey(
      'pkcs8',
      pkcs8,
      { name: this.RSA_ALG, hash: this.RSA_HASH } as RsaOaepParams,
      true,
      ['decrypt'],
    );
    const jwk = await crypto.subtle.exportKey('jwk', privateKey);
    if (!jwk.n || !jwk.e) {
      throw new Error('The private key has no RSA public component.');
    }
    const publicJwk: JsonWebKey = {
      kty: jwk.kty,
      n: jwk.n,
      e: jwk.e,
      ext: true,
      key_ops: ['encrypt'],
    };
    const publicKey = await crypto.subtle.importKey(
      'jwk',
      publicJwk,
      { name: this.RSA_ALG, hash: this.RSA_HASH } as RsaOaepParams,
      true,
      ['encrypt'],
    );
    const spki = await crypto.subtle.exportKey('spki', publicKey);
    return this.arrayBufferToPem(spki, 'PUBLIC KEY');
  }

  private async exportPublicKeyPem(key: CryptoKey): Promise<string> {
    const buffer = await crypto.subtle.exportKey('spki', key);
    return this.arrayBufferToPem(buffer, 'PUBLIC KEY');
  }

  private async exportPrivateKeyPem(key: CryptoKey): Promise<string> {
    const buffer = await crypto.subtle.exportKey('pkcs8', key);
    return this.arrayBufferToPem(buffer, 'PRIVATE KEY');
  }

  // Hybrid flow: AES-256-GCM encrypts the payload; RSA-OAEP wraps the session key
  // for the recipient and, when provided, the sender's own history copy.
  async encryptMessage(
    plaintext: string,
    recipientPublicKeyPem: string,
    senderPublicKeyPem?: string,
  ): Promise<{
    content: string;
    sessionKey: string;
    senderKey?: string;
    iv: string;
    authTag: string;
  }> {
    const sessionKey = await this.generateSessionKey();
    const { iv, cipherText, authTag } = await this.encryptContent(
      plaintext,
      sessionKey,
    );
    const sessionKeyWrapped = await this.wrapSessionKey(
      sessionKey,
      recipientPublicKeyPem,
    );
    const senderKey = senderPublicKeyPem
      ? await this.wrapSessionKey(sessionKey, senderPublicKeyPem)
      : undefined;
    return {
      content: cipherText,
      sessionKey: sessionKeyWrapped,
      ...(senderKey !== undefined && { senderKey }),
      iv,
      authTag,
    };
  }

  async decryptMessage(
    cipherText: string,
    iv: string,
    authTag: string,
    wrappedSessionKey: string,
    privateKeyPem: string,
  ): Promise<string> {
    const sessionKey = await this.unwrapSessionKey(
      wrappedSessionKey,
      privateKeyPem,
    );
    return this.decryptContent(cipherText, iv, authTag, sessionKey);
  }

  async generateSessionKey(): Promise<Uint8Array> {
    return crypto.getRandomValues(new Uint8Array(32));
  }

  async encryptMedia(data: ArrayBuffer): Promise<{
    cipherText: ArrayBuffer;
    key: string;
    iv: string;
  }> {
    const key = crypto.getRandomValues(new Uint8Array(32));
    const iv = crypto.getRandomValues(new Uint8Array(16));
    const aesKey = await crypto.subtle.importKey(
      'raw',
      key as unknown as BufferSource,
      { name: this.AES_ALG, length: this.AES_KEY_SIZE },
      false,
      ['encrypt'],
    );
    const cipherText = await crypto.subtle.encrypt(
      { name: this.AES_ALG, iv: iv as unknown as BufferSource },
      aesKey,
      data,
    );

    return {
      cipherText,
      key: this.arrayBufferToBase64(key),
      iv: this.arrayBufferToBase64(iv),
    };
  }

  async encryptBytes(
    data: ArrayBuffer,
    recipientPublicKeyPem: string,
    additionalData?: Uint8Array,
  ): Promise<{
    content: string;
    sessionKey: string;
    iv: string;
    authTag: string;
  }> {
    const sessionKey = await this.generateSessionKey();
    const { iv, cipherText, authTag } = await this.encryptAesGcm(data, sessionKey, additionalData);
    const sessionKeyWrapped = await this.wrapSessionKey(sessionKey, recipientPublicKeyPem);
    return {
      content: cipherText,
      sessionKey: sessionKeyWrapped,
      iv,
      authTag,
    };
  }

  async decryptBytes(
    cipherText: string,
    iv: string,
    authTag: string,
    wrappedSessionKey: string,
    privateKeyPem: string,
    additionalData?: Uint8Array,
  ): Promise<ArrayBuffer> {
    const sessionKey = await this.unwrapSessionKey(wrappedSessionKey, privateKeyPem);
    return this.decryptAesGcm(cipherText, iv, authTag, sessionKey, additionalData);
  }

  async decryptMedia(
    cipherText: ArrayBuffer,
    key: string,
    iv: string,
  ): Promise<ArrayBuffer> {
    const aesKey = await crypto.subtle.importKey(
      'raw',
      this.base64ToUint8Array(key) as unknown as BufferSource,
      { name: this.AES_ALG, length: this.AES_KEY_SIZE },
      false,
      ['decrypt'],
    );
    return crypto.subtle.decrypt(
      {
        name: this.AES_ALG,
        iv: this.base64ToUint8Array(iv) as unknown as BufferSource,
      },
      aesKey,
      cipherText,
    );
  }

  private async encryptAesGcm(
    data: BufferSource,
    sessionKey: Uint8Array,
    additionalData?: Uint8Array,
  ): Promise<{ iv: string; cipherText: string; authTag: string }> {
    const iv = crypto.getRandomValues(new Uint8Array(16));
    const aesKey = await crypto.subtle.importKey(
      'raw',
      sessionKey as unknown as BufferSource,
      { name: this.AES_ALG, length: this.AES_KEY_SIZE },
      false,
      ['encrypt'],
    );
    const encrypted = await crypto.subtle.encrypt(
      {
        name: this.AES_ALG,
        iv,
        ...(additionalData
          ? { additionalData: additionalData as unknown as BufferSource }
          : {}),
      },
      aesKey,
      data,
    );
    const combined = new Uint8Array(encrypted);
    const cipherText = combined.slice(0, combined.byteLength - 16);
    const authTag = combined.slice(combined.byteLength - 16);
    return {
      iv: this.arrayBufferToBase64(iv),
      cipherText: this.arrayBufferToBase64(cipherText),
      authTag: this.arrayBufferToBase64(authTag),
    };
  }

  private async decryptAesGcm(
    cipherText: string,
    iv: string,
    authTag: string,
    sessionKey: Uint8Array,
    additionalData?: Uint8Array,
  ): Promise<ArrayBuffer> {
    const aesKey = await crypto.subtle.importKey(
      'raw',
      sessionKey as unknown as BufferSource,
      { name: this.AES_ALG, length: this.AES_KEY_SIZE },
      false,
      ['decrypt'],
    );
    const cipherBytes = this.base64ToUint8Array(cipherText);
    const tagBytes = this.base64ToUint8Array(authTag);
    const combined = new Uint8Array(cipherBytes.byteLength + tagBytes.byteLength);
    combined.set(cipherBytes, 0);
    combined.set(tagBytes, cipherBytes.byteLength);
    return crypto.subtle.decrypt(
      {
        name: this.AES_ALG,
        iv: this.base64ToUint8Array(iv) as BufferSource,
        ...(additionalData
          ? { additionalData: additionalData as unknown as BufferSource }
          : {}),
      },
      aesKey,
      combined,
    );
  }

  private async encryptContent(
    plaintext: string,
    sessionKey: Uint8Array,
  ): Promise<{ iv: string; cipherText: string; authTag: string }> {
    const encoded = new TextEncoder().encode(plaintext);
    return this.encryptAesGcm(encoded, sessionKey);
  }

  private async decryptContent(
    cipherText: string,
    iv: string,
    authTag: string,
    sessionKey: Uint8Array,
  ): Promise<string> {
    const decrypted = await this.decryptAesGcm(cipherText, iv, authTag, sessionKey);
    return new TextDecoder().decode(decrypted);
  }

  private async wrapSessionKey(
    sessionKey: Uint8Array,
    publicKeyPem: string,
  ): Promise<string> {
    const publicKey = await this.importPublicKey(publicKeyPem);
    const encrypted = await crypto.subtle.encrypt(
      { name: this.RSA_ALG, hash: this.RSA_HASH } as RsaOaepParams,
      publicKey,
      sessionKey as unknown as BufferSource,
    );
    return this.arrayBufferToBase64(new Uint8Array(encrypted));
  }

  private async unwrapSessionKey(
    wrappedSessionKey: string,
    privateKeyPem: string,
  ): Promise<Uint8Array> {
    const privateKey = await this.importPrivateKey(privateKeyPem);
    const decrypted = await crypto.subtle.decrypt(
      { name: this.RSA_ALG, hash: this.RSA_HASH } as RsaOaepParams,
      privateKey,
      this.base64ToUint8Array(wrappedSessionKey) as BufferSource,
    );
    return new Uint8Array(decrypted as ArrayBufferLike);
  }

  private pemToArrayBuffer(pem: string, type: 'PUBLIC KEY' | 'PRIVATE KEY'): ArrayBuffer {
    const b64 = pem
      .replace(new RegExp(`-----BEGIN ${type}-----`, 'g'), '')
      .replace(new RegExp(`-----END ${type}-----`, 'g'), '')
      .replace(/\s/g, '');
    return this.base64ToArrayBuffer(b64);
  }

  private arrayBufferToPem(buffer: ArrayBuffer, type: 'PUBLIC KEY' | 'PRIVATE KEY'): string {
    const b64 = this.arrayBufferToBase64(new Uint8Array(buffer));
    const wrapped = b64.match(/.{1,64}/g)?.join('\n') || b64;
    return `-----BEGIN ${type}-----\n${wrapped}\n-----END ${type}-----`;
  }

  private arrayBufferToBase64(data: Uint8Array | ArrayBuffer): string {
    const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
    const chunkSize = 0x8000;
    const chunks: string[] = [];
    for (let i = 0; i < bytes.byteLength; i += chunkSize) {
      chunks.push(
        String.fromCharCode(...bytes.subarray(i, Math.min(i + chunkSize, bytes.byteLength))),
      );
    }
    return btoa(chunks.join(''));
  }

  private base64ToArrayBuffer(base64: string): ArrayBuffer {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes.buffer;
  }

  private base64ToUint8Array(base64: string): Uint8Array {
    return new Uint8Array(this.base64ToArrayBuffer(base64));
  }
}
