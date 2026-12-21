import {
  Component,
  OnDestroy,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import {
  FormBuilder,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { RouterLink } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import { AuthService } from '../../core/services/auth.service';
import { EncryptionService } from '../../core/services/encryption.service';
import { LanguageService } from '../../core/services/language.service';
import { formatBytes } from '../../core/services/media.service';
import { loadKeyPair } from '../../core/storage/indexed-db';
import { copyText } from '../../core/utils/clipboard';
import {
  encryptedFileAad,
  normalizeMimeType,
  parseEncryptedPayload,
  sanitizeFileName,
} from '../../core/utils/crypto-file';

/** Files larger than this are rejected before reading them into memory. */
export const MAX_CRYPTO_FILE_BYTES = 50 * 1024 * 1024;
/** Encrypted blocks are base64 JSON, so allow the encoding overhead. */
export const MAX_ENCRYPTED_FILE_BYTES = 72 * 1024 * 1024;

const ENCRYPTED_FILE_MIME = 'application/json';

interface EncryptedFileResult {
  /** Suggested download name, e.g. report.pdf.kryptic. */
  name: string;
  originalName: string;
  size: number;
  url: string;
}

interface SelectedDecryptFile {
  name: string;
  size: number;
  text: string;
}

interface DecryptedFileResult {
  name: string;
  mime: string;
  size: number;
  url: string;
}

type CopyTarget = 'encrypt' | 'decrypt' | '';

/**
 * `/crypto` - stand-alone encryption and decryption helpers.
 *
 * Encrypt turns a message or any file the user selects into a copyable or
 * downloadable JSON block. Decrypt reverses either form using the private key
 * this browser already holds in IndexedDB for the signed-in account; the key
 * is never asked for or exported. Files are processed as raw bytes locally and
 * are never uploaded or opened automatically.
 */
@Component({
  selector: 'app-crypto-page',
  standalone: true,
  imports: [ReactiveFormsModule, RouterLink, TranslocoPipe],
  templateUrl: './crypto.page.html',
  styleUrl: './crypto.page.scss',
})
export class CryptoPage implements OnInit, OnDestroy {
  private readonly fb = inject(FormBuilder);
  private readonly auth = inject(AuthService);
  private readonly encryption = inject(EncryptionService);
  private readonly language = inject(LanguageService);

  protected readonly encryptForm = this.fb.nonNullable.group({
    message: [''],
    publicKey: ['', [Validators.required]],
  });
  protected readonly encryptBusy = signal(false);
  protected readonly encryptError = signal('');
  protected readonly encryptOutput = signal('');
  protected readonly encryptFile = signal<File | null>(null);
  protected readonly encryptedFile = signal<EncryptedFileResult | null>(null);

  protected readonly decryptForm = this.fb.nonNullable.group({
    encryptedText: [''],
  });
  protected readonly decryptBusy = signal(false);
  protected readonly decryptError = signal('');
  protected readonly decryptOutput = signal('');
  protected readonly decryptFile = signal<SelectedDecryptFile | null>(null);
  protected readonly decryptedFile = signal<DecryptedFileResult | null>(null);
  protected readonly decryptFileAccept =
    '.kryptic,.json,.txt,application/json,text/plain,application/octet-stream';
  protected readonly maxFileSizeLabel = computed(() =>
    this.language.localizeNumericText(formatBytes(MAX_CRYPTO_FILE_BYTES)),
  );

  protected readonly copied = signal<CopyTarget>('');
  protected readonly copyNotice = signal('');
  protected readonly copyError = signal('');

  protected readonly keyStatus = signal<'loading' | 'ready' | 'missing' | 'error'>(
    'loading',
  );
  protected readonly keyOwner = signal('');

  private copyTimer: ReturnType<typeof setTimeout> | null = null;
  private decryptReadToken = 0;
  private readonly objectUrls = new Set<string>();

  ngOnInit(): void {
    void this.refreshKeyStatus();
  }

  ngOnDestroy(): void {
    this.clearCopyTimer();
    this.decryptReadToken++;
    this.revokeAllObjectUrls();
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

  // ------------------------------ file pickers ----------------------------

  protected onEncryptFileSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0] ?? null;
    // Allow selecting the same file again after removing it.
    input.value = '';
    this.clearCopyFeedback();
    this.encryptError.set('');
    if (!file) {
      return;
    }
    this.encryptFile.set(null);
    this.encryptOutput.set('');
    this.setEncryptedFile(null);
    this.copied.set('');
    if (file.size === 0) {
      this.encryptError.set(this.language.translate('crypto.errors.emptyFile', { name: file.name }));
      return;
    }
    if (file.size > MAX_CRYPTO_FILE_BYTES) {
      this.encryptError.set(
        this.language.translate('crypto.errors.tooLargeFile', {
          name: file.name,
          max: this.formatFileSize(MAX_CRYPTO_FILE_BYTES),
        }),
      );
      return;
    }
    this.encryptFile.set(file);
  }

  protected removeEncryptFile(): void {
    this.encryptFile.set(null);
    this.encryptError.set('');
  }

  protected async onDecryptFileSelected(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0] ?? null;
    input.value = '';
    const token = ++this.decryptReadToken;
    this.clearCopyFeedback();
    this.decryptError.set('');
    if (!file) {
      return;
    }
    this.decryptFile.set(null);
    this.decryptOutput.set('');
    this.setDecryptedFile(null);
    this.copied.set('');
    if (file.size === 0) {
      this.decryptError.set(this.language.translate('crypto.errors.emptyFile', { name: file.name }));
      return;
    }
    if (file.size > MAX_ENCRYPTED_FILE_BYTES) {
      this.decryptError.set(
        this.language.translate('crypto.errors.tooLargeEncryptedFile', {
          name: file.name,
          max: this.formatFileSize(MAX_ENCRYPTED_FILE_BYTES),
        }),
      );
      return;
    }

    let text: string;
    try {
      text = await file.text();
    } catch {
      if (token === this.decryptReadToken) {
        this.decryptError.set(
          this.language.translate('crypto.errors.readFailed', { name: file.name }),
        );
      }
      return;
    }
    if (token !== this.decryptReadToken) {
      return;
    }
    if (!parseEncryptedPayload(text)) {
      this.decryptError.set(
        this.language.translate('crypto.errors.invalidEncryptedFile', { name: file.name }),
      );
      return;
    }

    this.decryptFile.set({ name: file.name, size: file.size, text });
  }

  protected removeDecryptFile(): void {
    this.decryptReadToken++;
    this.decryptFile.set(null);
    this.decryptError.set('');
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
    const file = this.encryptFile();
    if (!file && !message.trim()) {
      this.encryptError.set(this.language.translate('crypto.errors.messageOrFileRequired'));
      return;
    }

    this.encryptBusy.set(true);
    this.encryptOutput.set('');
    this.setEncryptedFile(null);
    this.copied.set('');
    try {
      if (file) {
        const bytes = await file.arrayBuffer();
        const metadata = {
          name: sanitizeFileName(file.name),
          mime: normalizeMimeType(file.type),
          size: bytes.byteLength,
        };
        const payload = await this.encryption.encryptBytes(
          bytes,
          publicKey.trim(),
          encryptedFileAad(metadata),
        );
        const envelope = {
          type: 'kryptic-encrypted-file',
          version: 1,
          algorithm: 'RSA-OAEP-4096/SHA-256 + AES-256-GCM',
          fileName: metadata.name,
          mimeType: metadata.mime,
          fileSize: metadata.size,
          content: payload.content,
          sessionKey: payload.sessionKey,
          iv: payload.iv,
          authTag: payload.authTag,
        };
        const blob = new Blob([JSON.stringify(envelope)], {
          type: ENCRYPTED_FILE_MIME,
        });
        const url = this.createObjectUrl(blob);
        this.encryptedFile.set({
          name: `${metadata.name}.kryptic`,
          originalName: metadata.name,
          size: blob.size,
          url,
        });
        return;
      }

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
      const keyProblem = error instanceof Error && /RSA|key|PEM/i.test(error.message);
      this.encryptError.set(
        keyProblem
          ? this.language.translate('crypto.errors.invalidPublicKey')
          : file
            ? this.language.translate('crypto.errors.encryptFileFailed')
            : this.language.translate('crypto.errors.encryptMessageFailed'),
      );
    } finally {
      this.encryptBusy.set(false);
    }
  }

  // ------------------------------ decrypt ---------------------------------

  protected async decrypt(): Promise<void> {
    this.decryptError.set('');
    this.clearCopyFeedback();

    const selectedFile = this.decryptFile();
    const raw = selectedFile?.text ?? this.decryptForm.getRawValue().encryptedText;
    if (!raw.trim()) {
      this.decryptError.set(
        selectedFile
          ? this.language.translate('crypto.errors.selectedFileEmpty')
          : this.language.translate('crypto.errors.encryptedTextRequired'),
      );
      return;
    }
    const payload = parseEncryptedPayload(raw);
    if (!payload) {
      this.decryptError.set(this.language.translate('crypto.errors.invalidEncryptedBlock'));
      return;
    }

    this.decryptBusy.set(true);
    this.decryptOutput.set('');
    this.setDecryptedFile(null);
    this.copied.set('');
    try {
      let key: { username: string; privateKeyPem: string } | null;
      try {
        key = await this.readPrivateKey();
      } catch {
        this.keyStatus.set('error');
        this.decryptError.set(this.language.translate('crypto.errors.privateKeyReadFailed'));
        return;
      }
      if (!key) {
        const owner = this.keyOwner();
        this.decryptError.set(
          owner
            ? this.language.translate('crypto.errors.privateKeyMissingFor', { owner })
            : this.language.translate('crypto.errors.privateKeyMissing'),
        );
        return;
      }

      try {
        const fileMeta = payload.file;
        if (payload.kind === 'file' && fileMeta) {
          const bytes = await this.encryption.decryptBytes(
            payload.content,
            payload.iv,
            payload.authTag,
            payload.sessionKey,
            key.privateKeyPem,
            encryptedFileAad(fileMeta),
          );
          if (bytes.byteLength !== fileMeta.size) {
            throw new Error('Decrypted file size does not match its envelope.');
          }
          const blob = new Blob([bytes], { type: fileMeta.mime });
          const url = this.createObjectUrl(blob);
          this.decryptedFile.set({
            name: fileMeta.name,
            mime: fileMeta.mime,
            size: bytes.byteLength,
            url,
          });
        } else {
          const plaintext = await this.encryption.decryptMessage(
            payload.content,
            payload.iv,
            payload.authTag,
            payload.sessionKey,
            key.privateKeyPem,
          );
          this.decryptOutput.set(plaintext);
        }
      } catch {
        this.decryptError.set(
          payload.kind === 'file'
            ? this.language.translate('crypto.errors.decryptFileFailed')
            : this.language.translate('crypto.errors.decryptBlockFailed'),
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
      this.copyError.set(this.language.translate('crypto.errors.clipboardFailed'));
      return;
    }
    this.copied.set(target);
    this.copyNotice.set(
      this.language.translate(
        target === 'encrypt' ? 'crypto.notices.encryptedCopied' : 'crypto.notices.decryptedCopied',
      ),
    );
    if (this.copyTimer) {
      clearTimeout(this.copyTimer);
    }
    this.copyTimer = setTimeout(() => {
      this.copied.set('');
      this.copyNotice.set('');
    }, 2500);
  }

  protected formatFileSize(bytes: number): string {
    return this.language.localizeNumericText(formatBytes(bytes));
  }

  // ------------------------------ object URLs -----------------------------

  private setEncryptedFile(result: EncryptedFileResult | null): void {
    const previous = this.encryptedFile();
    if (previous) {
      this.revokeObjectUrl(previous.url);
    }
    this.encryptedFile.set(result);
  }

  private setDecryptedFile(result: DecryptedFileResult | null): void {
    const previous = this.decryptedFile();
    if (previous) {
      this.revokeObjectUrl(previous.url);
    }
    this.decryptedFile.set(result);
  }

  private createObjectUrl(blob: Blob): string {
    const url = URL.createObjectURL(blob);
    this.objectUrls.add(url);
    return url;
  }

  private revokeObjectUrl(url: string): void {
    if (this.objectUrls.delete(url)) {
      URL.revokeObjectURL(url);
    }
  }

  private revokeAllObjectUrls(): void {
    for (const url of this.objectUrls) {
      URL.revokeObjectURL(url);
    }
    this.objectUrls.clear();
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
