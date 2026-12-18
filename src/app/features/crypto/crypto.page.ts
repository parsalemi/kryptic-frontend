import {
  Component,
  OnDestroy,
  OnInit,
  inject,
  signal,
} from '@angular/core';
import {
  FormBuilder,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { RouterLink } from '@angular/router';
import { AuthService } from '../../core/services/auth.service';
import { EncryptionService } from '../../core/services/encryption.service';
import { loadKeyPair } from '../../core/storage/indexed-db';
import { copyText } from '../../core/utils/clipboard';

/** Encrypted block the decrypt form understands, in either app or wire keys. */
interface EncryptedPayload {
  content: string;
  sessionKey: string;
  iv: string;
  authTag: string;
}

type CopyTarget = 'encrypt' | 'decrypt' | '';

function readString(
  source: Record<string, unknown>,
  ...keys: string[]
): string {
  for (const key of keys) {
    const value = source[key];
    if (typeof value === 'string' && value.trim()) {
      return value.trim();
    }
  }
  return '';
}

/**
 * Parse the JSON block produced by the encrypt form. Also accepts the raw
 * envelope shape returned by the admin messages endpoint (`session_key`,
 * `auth_tag`) so a ciphertext copied from there can be decrypted too.
 */
function parseEncryptedPayload(raw: string): EncryptedPayload | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return null;
  }
  const record = parsed as Record<string, unknown>;
  const payload: EncryptedPayload = {
    content: readString(record, 'content', 'ciphertext', 'cipher_text'),
    sessionKey: readString(record, 'sessionKey', 'session_key'),
    iv: readString(record, 'iv'),
    authTag: readString(record, 'authTag', 'auth_tag', 'tag'),
  };
  if (
    !payload.content ||
    !payload.sessionKey ||
    !payload.iv ||
    !payload.authTag
  ) {
    return null;
  }
  return payload;
}

/**
 * `/crypto` - stand-alone encryption and decryption helpers.
 *
 * Encrypt turns a message + recipient public key into a copyable JSON block.
 * Decrypt reverses it using the private key this browser already holds in
 * IndexedDB for the signed-in account; the key is never asked for or exported.
 */
@Component({
  selector: 'app-crypto-page',
  standalone: true,
  imports: [ReactiveFormsModule, RouterLink],
  templateUrl: './crypto.page.html',
  styleUrl: './crypto.page.scss',
})
export class CryptoPage implements OnInit, OnDestroy {
  private readonly fb = inject(FormBuilder);
  private readonly auth = inject(AuthService);
  private readonly encryption = inject(EncryptionService);

  protected readonly encryptForm = this.fb.nonNullable.group({
    message: ['', [Validators.required]],
    publicKey: ['', [Validators.required]],
  });
  protected readonly encryptBusy = signal(false);
  protected readonly encryptError = signal('');
  protected readonly encryptOutput = signal('');

  protected readonly decryptForm = this.fb.nonNullable.group({
    encryptedText: ['', [Validators.required]],
  });
  protected readonly decryptBusy = signal(false);
  protected readonly decryptError = signal('');
  protected readonly decryptOutput = signal('');

  protected readonly copied = signal<CopyTarget>('');
  protected readonly copyNotice = signal('');
  protected readonly copyError = signal('');

  protected readonly keyStatus = signal<'loading' | 'ready' | 'missing' | 'error'>(
    'loading',
  );
  protected readonly keyOwner = signal('');

  private copyTimer: ReturnType<typeof setTimeout> | null = null;

  ngOnInit(): void {
    void this.refreshKeyStatus();
  }

  ngOnDestroy(): void {
    this.clearCopyTimer();
  }

  // ------------------------------- keys -----------------------------------

  /** Read the matching private key for the signed-in user from IndexedDB. */
  private async readPrivateKey(): Promise<{
    username: string;
    privateKeyPem: string;
  } | null> {
    const me = await this.auth.me();
    if (!me) {
      return null;
    }
    this.keyOwner.set(me.username);
    const pair = await loadKeyPair(me.id, me.publicKey || undefined);
    this.keyStatus.set(pair ? 'ready' : 'missing');
    return pair ? { username: me.username, privateKeyPem: pair.privateKeyPem } : null;
  }

  private async refreshKeyStatus(): Promise<void> {
    try {
      const me = await this.auth.me();
      if (!me) {
        this.keyStatus.set('error');
        return;
      }
      this.keyOwner.set(me.username);
      const pair = await loadKeyPair(me.id, me.publicKey || undefined);
      this.keyStatus.set(pair ? 'ready' : 'missing');
    } catch {
      this.keyStatus.set('error');
    }
  }

  // ------------------------------ encrypt ---------------------------------

  protected async encrypt(): Promise<void> {
    this.encryptError.set('');
    this.clearCopyFeedback();
    if (this.encryptForm.invalid) {
      this.encryptForm.markAllAsTouched();
      return;
    }

    const { message, publicKey } = this.encryptForm.getRawValue();
    if (!message.trim()) {
      this.encryptError.set('Enter a message to encrypt.');
      return;
    }

    this.encryptBusy.set(true);
    this.encryptOutput.set('');
    this.copied.set('');
    try {
      const payload = await this.encryption.encryptMessage(
        message,
        publicKey.trim(),
      );
      const envelope = {
        type: 'kryptic-encrypted-message',
        version: 1,
        algorithm: 'RSA-OAEP-4096/SHA-256 + AES-256-GCM',
        content: payload.content,
        sessionKey: payload.sessionKey,
        iv: payload.iv,
        authTag: payload.authTag,
      };
      this.encryptOutput.set(JSON.stringify(envelope, null, 2));
    } catch (error: unknown) {
      this.encryptError.set(
        error instanceof Error && /RSA|key|PEM/i.test(error.message)
          ? 'Could not encrypt with that public key. Paste an RSA public key in PEM format (BEGIN PUBLIC KEY).'
          : 'Could not encrypt the message with that public key. Check the key and try again.',
      );
    } finally {
      this.encryptBusy.set(false);
    }
  }

  // ------------------------------ decrypt ---------------------------------

  protected async decrypt(): Promise<void> {
    this.decryptError.set('');
    this.clearCopyFeedback();
    if (this.decryptForm.invalid) {
      this.decryptForm.markAllAsTouched();
      return;
    }

    const raw = this.decryptForm.getRawValue().encryptedText;
    if (!raw.trim()) {
      this.decryptError.set('Paste the encrypted text to decrypt.');
      return;
    }
    const payload = parseEncryptedPayload(raw);
    if (!payload) {
      this.decryptError.set(
        'The encrypted text is not a valid Kryptic block. Paste the full JSON output produced by the encrypt form (content, sessionKey, iv and authTag).',
      );
      return;
    }

    this.decryptBusy.set(true);
    this.decryptOutput.set('');
    this.copied.set('');
    try {
      let key: { username: string; privateKeyPem: string } | null;
      try {
        key = await this.readPrivateKey();
      } catch {
        this.keyStatus.set('error');
        this.decryptError.set(
          'Could not read your profile or stored private key. Check your connection and try again.',
        );
        return;
      }
      if (!key) {
        const owner = this.keyOwner();
        this.decryptError.set(
          owner
            ? `This browser does not hold the private key for ${owner}. Import it on the Account page first.`
            : 'No matching private key was found for your account. Import it on the Account page first.',
        );
        return;
      }

      try {
        const plaintext = await this.encryption.decryptMessage(
          payload.content,
          payload.iv,
          payload.authTag,
          payload.sessionKey,
          key.privateKeyPem,
        );
        this.decryptOutput.set(plaintext);
      } catch {
        this.decryptError.set(
          'Could not decrypt this block. Make sure the ciphertext is complete and was encrypted for this account’s public key.',
        );
      }
    } finally {
      this.decryptBusy.set(false);
    }
  }

  // -------------------------------- copy ----------------------------------

  protected async copyOutput(target: 'encrypt' | 'decrypt'): Promise<void> {
    const value = target === 'encrypt' ? this.encryptOutput() : this.decryptOutput();
    this.clearCopyFeedback();
    if (!value) {
      return;
    }
    const ok = await copyText(value);
    if (!ok) {
      this.copyError.set(
        'Could not access the clipboard. Select the output text and copy it manually.',
      );
      return;
    }
    this.copied.set(target);
    this.copyNotice.set(
      target === 'encrypt'
        ? 'Encrypted output copied to the clipboard.'
        : 'Decrypted text copied to the clipboard.',
    );
    if (this.copyTimer) {
      clearTimeout(this.copyTimer);
    }
    this.copyTimer = setTimeout(() => {
      this.copied.set('');
      this.copyNotice.set('');
    }, 2500);
  }

  private clearCopyTimer(): void {
    if (this.copyTimer) {
      clearTimeout(this.copyTimer);
      this.copyTimer = null;
    }
  }

  private clearCopyFeedback(): void {
    this.copyNotice.set('');
    this.copyError.set('');
  }
}
