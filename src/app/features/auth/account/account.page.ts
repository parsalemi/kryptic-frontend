import {
  Component,
  computed,
  HostListener,
  inject,
  OnDestroy,
  OnInit,
  signal,
  WritableSignal,
} from '@angular/core';
import {
  FormBuilder,
  FormControl,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { Router, NavigationEnd, RouterLink } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import { filter, Subscription } from 'rxjs';
import { AuthService } from '../../../core/services/auth.service';
import { EncryptionService } from '../../../core/services/encryption.service';
import { LanguageService } from '../../../core/services/language.service';
import { UserService } from '../../../core/services/user.service';
import { LocalizedError } from '../../../core/i18n/error-translator';
import { User } from '../../../core/models/user';
import {
  AVATAR_OPTIONS,
  AvatarId,
} from '../../../core/models/avatar';
import { copyText } from '../../../core/utils/clipboard';
import { AvatarComponent } from '../../../shared/components/avatar/avatar.component';
import { RecoveryCodesComponent } from '../recovery-codes/recovery-codes.component';
import {
  loadKeyPair,
  publicKeysMatch,
  removeKeyPair,
  removeLegacyKeyPair,
  saveKeyPair,
} from '../../../core/storage/indexed-db';

/**
 * Account page — shows and edits the authenticated user's profile.
 *
 * All state is exposed as Angular Signals for reactive rendering:
 *   - user      - cached profile from AuthService (set during login)
 *   - loading   - whether a request is in flight
 *   - error     - last error message
 *   - saving    - whether the save request is in flight
 *   - editing   - whether the form is in edit mode
 *
 * Subscribes to router NavigationEnd events so the page always refreshes when
 * navigated to (Angular's default route reuse strategy would otherwise skip
 * ngOnInit on repeat visits).
 */
@Component({
  selector: 'app-account',
  standalone: true,
  imports: [
    ReactiveFormsModule,
    RouterLink,
    RecoveryCodesComponent,
    AvatarComponent,
    TranslocoPipe,
  ],
  templateUrl: './account.html',
  styleUrl: './account.scss',
})
export class AccountPage implements OnInit, OnDestroy {
  private readonly auth = inject(AuthService);
  private readonly userService = inject(UserService);
  private readonly encryption = inject(EncryptionService);
  private readonly router = inject(Router);
  private readonly fb = inject(FormBuilder);
  private readonly language = inject(LanguageService);

  private readonly routerSub = new Subscription();

  protected readonly form = this.fb.group({
    username: ['', [Validators.required, Validators.minLength(3), Validators.maxLength(50)]],
    password: ['', [Validators.minLength(8)]],
  });

  /** Password confirmation before replacing the backup codes. */
  protected readonly recoveryForm = this.fb.group({
    password: ['', [Validators.required, Validators.minLength(8)]],
  });

  /** Reactive user profile. Populated from AuthService signal or backend. */
  protected readonly user: WritableSignal<User | null> = signal<User | null>(null);
  /** Reactive loading state. */
  protected readonly loading: WritableSignal<boolean> = signal<boolean>(false);
  /** Reactive error message. */
  protected readonly error: WritableSignal<string> = signal<string>('');
  /** Reactive saving state. */
  protected readonly saving: WritableSignal<boolean> = signal<boolean>(false);
  /** Reactive editing state. */
  protected readonly editing: WritableSignal<boolean> = signal<boolean>(false);

  /** Avatar choices rendered by the picker. */
  protected readonly avatars = AVATAR_OPTIONS;
  /** The avatar currently stored for this account; null means initials. */
  protected readonly selectedAvatar = computed<AvatarId | null>(
    () => this.user()?.avatarId ?? null,
  );
  /** Whether the avatar picker dialog is open. */
  protected readonly avatarPickerOpen: WritableSignal<boolean> = signal<boolean>(false);
  /** Whether an avatar change is being saved. */
  protected readonly avatarSaving: WritableSignal<boolean> = signal<boolean>(false);
  /** Success message for avatar changes. */
  protected readonly avatarNotice: WritableSignal<string> = signal<string>('');
  /** Error message for avatar changes. */
  protected readonly avatarError: WritableSignal<string> = signal<string>('');

  /** Whether this browser holds the private key matching the backend key. */
  protected readonly keyPresent: WritableSignal<boolean> = signal<boolean>(false);
  /** SHA-256 fingerprint of the backend public key (grouped hex). */
  protected readonly keyFingerprint: WritableSignal<string> = signal<string>('');
  /** Whether a new key pair is being generated/uploaded. */
  protected readonly regeneratingKey: WritableSignal<boolean> = signal<boolean>(false);
  /** Whether the destructive confirmation is showing. */
  protected readonly confirmRegenerate: WritableSignal<boolean> = signal<boolean>(false);
  /** Success message for key operations. */
  protected readonly keyNotice: WritableSignal<string> = signal<string>('');
  /** Error message for key operations. */
  protected readonly keyError: WritableSignal<string> = signal<string>('');

  /** Number of unused backup codes, or null while unknown. */
  protected readonly recoveryRemaining: WritableSignal<number | null> = signal<number | null>(null);
  /** Localized "N unused" badge text for the remaining recovery codes. */
  protected readonly unusedLabel = computed(() => {
    const remaining = this.recoveryRemaining();
    if (remaining === null) {
      return '';
    }
    return this.language.translate('auth.account.unusedCount', {
      count: this.language.formatNumber(remaining),
    });
  });
  /** Newly generated codes, shown once until dismissed. */
  protected readonly recoveryCodes: WritableSignal<string[]> = signal<string[]>([]);
  /** Whether the password confirmation form is showing. */
  protected readonly confirmRegenerateRecovery: WritableSignal<boolean> = signal<boolean>(false);
  /** Whether a new code set is being generated. */
  protected readonly regeneratingRecovery: WritableSignal<boolean> = signal<boolean>(false);
  /** Message after a successful regeneration. */
  protected readonly recoveryNotice: WritableSignal<string> = signal<string>('');
  /** Error message for recovery-code operations. */
  protected readonly recoveryError: WritableSignal<string> = signal<string>('');

  /** PEM pasted by the user to restore the private key on this device. */
  protected readonly importKeyControl = new FormControl('', { nonNullable: true });
  /** Whether the pasted key is being validated and stored. */
  protected readonly importingKey: WritableSignal<boolean> = signal<boolean>(false);
  /** Success message for private-key import (kept separate from copy/generate). */
  protected readonly importKeyNotice: WritableSignal<string> = signal<string>('');
  /** Error message for private-key import (kept separate from copy/generate). */
  protected readonly importKeyError: WritableSignal<string> = signal<string>('');

  async ngOnInit(): Promise<void> {
    // Always refresh when this route is activated (handles route reuse).
    this.routerSub.add(
      this.router.events
        .pipe(filter((e): e is NavigationEnd => e instanceof NavigationEnd))
        .subscribe(() => {
          void this.loadAccount();
        }),
    );

    await this.loadAccount();
  }

  async loadAccount(): Promise<void> {
    this.loading.set(true);
    this.error.set('');
    try {
      // Always fetch from the backend: another device may have replaced this
      // account's public key, and the cached profile would then claim this
      // browser still holds the matching private key.
      const user = (await this.userService.me()) ?? this.auth.user();
      if (!user) {
        throw new Error('No user data available. Please log in again.');
      }
      this.user.set(user);
      this.form.patchValue({
        username: user.username,
        password: '',
      });
      await this.refreshKeyStatus(user);
      await this.loadRecoveryStatus();
    } catch (err: unknown) {
      this.error.set(this.language.errorMessage(err, 'errors.client.accountLoadFailed'));
      if (err instanceof Error && err.message.includes('401')) {
        await this.auth.logout().catch(() => {
          /* best-effort */
        });
        await this.router.navigateByUrl('/login');
      }
    } finally {
      this.loading.set(false);
    }
  }

  async updateProfile(): Promise<void> {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    this.saving.set(true);
    this.error.set('');
    try {
      const username = this.form.value.username?.trim();
      const password = this.form.value.password?.trim();

      const updated = await this.userService.updateProfile({
        ...(username ? { username } : {}),
        ...(password ? { password } : {}),
      });

      if (!updated) {
        throw new Error('Profile update returned no user.');
      }

      this.user.set(updated);
      this.auth.setUser(updated);
      this.form.patchValue({
        username: updated.username,
        password: '',
      });
      this.editing.set(false);
    } catch (err: unknown) {
      this.error.set(this.language.errorMessage(err, 'errors.client.profileUpdateFailed'));
    } finally {
      this.saving.set(false);
    }
  }

  /** Open the avatar picker dialog. */
  openAvatarPicker(): void {
    this.avatarError.set('');
    this.avatarPickerOpen.set(true);
  }

  closeAvatarPicker(): void {
    this.avatarPickerOpen.set(false);
  }

  /** Escape closes the picker when it is open. */
  @HostListener('document:keydown.escape')
  protected handleEscape(): void {
    if (this.avatarPickerOpen()) {
      this.closeAvatarPicker();
    }
  }

  /**
   * Persist one of the bundled avatars, or clear it with null so the account
   * shows the username's initial instead. The choice is stored on the backend
   * so it follows the account to every device.
   */
  async selectAvatar(avatarId: AvatarId | null): Promise<void> {
    const user = this.user();
    if (!user || this.avatarSaving()) {
      return;
    }
    if (this.selectedAvatar() === avatarId) {
      this.closeAvatarPicker();
      return;
    }

    this.avatarSaving.set(true);
    this.avatarNotice.set('');
    this.avatarError.set('');
    try {
      const updated = await this.userService.updateProfile({ avatar_id: avatarId });
      if (!updated) {
        throw new Error('The server did not return the updated profile.');
      }
      this.user.set(updated);
      this.auth.setUser(updated);
      this.avatarNotice.set(
        this.language.translate(
          avatarId ? 'auth.account.avatarUpdated' : 'auth.account.avatarRemoved',
        ),
      );
      this.closeAvatarPicker();
    } catch (err: unknown) {
      this.avatarError.set(this.language.errorMessage(err, 'errors.client.avatarUpdateFailed'));
    } finally {
      this.avatarSaving.set(false);
    }
  }

  /**
   * Recompute whether this browser can read the user's messages.
   *
   * A pair only counts as present when its public half matches the key the
   * backend holds for the account; a stale pair from an old install would
   * otherwise silently fail to decrypt everything.
   */
  private async refreshKeyStatus(user: User): Promise<void> {
    this.keyFingerprint.set(await this.encryption.fingerprint(user.publicKey));
    if (!user.publicKey) {
      this.keyPresent.set(false);
      return;
    }
    const pair = await loadKeyPair(user.id, user.publicKey);
    this.keyPresent.set(!!pair);
  }

  /** Fetch how many one-time recovery codes are still unused. */
  private async loadRecoveryStatus(): Promise<void> {
    this.recoveryError.set('');
    try {
      const status = await this.auth.getRecoveryCodeStatus();
      this.recoveryRemaining.set(status.remaining);
    } catch (err: unknown) {
      this.recoveryError.set(
        this.language.errorMessage(err, 'errors.client.recoveryCodesLoadFailed'),
      );
    }
  }

  requestRegenerateRecovery(): void {
    this.recoveryError.set('');
    this.recoveryNotice.set('');
    this.confirmRegenerateRecovery.set(true);
  }

  cancelRegenerateRecovery(): void {
    this.confirmRegenerateRecovery.set(false);
    this.recoveryForm.reset();
  }

  /**
   * Replace every backup code after confirming the account password. The old
   * set stops working immediately, so the user is reminded to save the new one.
   */
  async regenerateRecoveryCodes(): Promise<void> {
    this.recoveryError.set('');
    this.recoveryNotice.set('');
    if (this.recoveryForm.invalid) {
      this.recoveryForm.markAllAsTouched();
      return;
    }

    this.regeneratingRecovery.set(true);
    try {
      const result = await this.auth.regenerateRecoveryCodes(
        this.recoveryForm.value.password!,
      );
      this.recoveryCodes.set(result.recovery_codes);
      this.recoveryRemaining.set(result.recovery_codes.length);
      this.confirmRegenerateRecovery.set(false);
      this.recoveryForm.reset();
      this.recoveryNotice.set(
        this.language.translate('auth.account.recoveryRegeneratedNotice'),
      );
    } catch (err: unknown) {
      this.recoveryError.set(
        this.language.errorMessage(err, 'errors.client.recoveryCodesGenerateFailed'),
      );
    } finally {
      this.regeneratingRecovery.set(false);
    }
  }

  /** Hide the one-time code list once the user confirms it is saved. */
  finishRecoveryCodes(): void {
    this.recoveryCodes.set([]);
  }

  /**
   * Replace the account's encryption key pair.
   *
   * The private key is written locally first, then the public key is uploaded.
   * If the upload fails the previous pair is restored, so the browser and the
   * backend never disagree about which key is in use. Old messages were
   * encrypted for the previous public key and cannot be recovered.
   */
  async regenerateKeyPair(): Promise<void> {
    const user = this.user();
    if (!user || this.regeneratingKey()) {
      return;
    }

    this.regeneratingKey.set(true);
    this.keyError.set('');
    this.keyNotice.set('');

    // Mismatch-tolerant read: keeps a stale pair around so it can be restored
    // if the upload fails.
    const previous = await loadKeyPair(user.id);

    try {
      const { publicKeyPem, privateKeyPem } = await this.encryption.generateKeyPair();
      await saveKeyPair(user.id, publicKeyPem, privateKeyPem);

      const updated = await this.userService.updateProfile({ public_key: publicKeyPem });
      if (!updated) {
        throw new Error('The server did not return the updated profile.');
      }

      // The new per-user record stays; only the obsolete single-user record is
      // removed (when it held this account's old key).
      await removeLegacyKeyPair(previous?.publicKeyPem ?? user.publicKey);

      this.user.set(updated);
      this.auth.setUser(updated);
      this.keyPresent.set(true);
      this.confirmRegenerate.set(false);
      this.keyNotice.set(this.language.translate('auth.account.newKeyPairNotice'));
      await this.refreshKeyStatus(updated);
    } catch (err: unknown) {
      // Roll back the local pair so it stays in sync with the backend key.
      try {
        if (previous) {
          await saveKeyPair(user.id, previous.publicKeyPem, previous.privateKeyPem);
        } else {
          await removeKeyPair(user.id);
        }
      } catch {
        /* best-effort rollback */
      }
      this.keyError.set(this.language.errorMessage(err, 'errors.client.newKeyPairFailed'));
      await this.refreshKeyStatus(user);
    } finally {
      this.regeneratingKey.set(false);
    }
  }

  /** Copy this account's public key (safe to share) to the clipboard. */
  async copyPublicKey(): Promise<void> {
    const user = this.user();
    this.keyNotice.set('');
    this.keyError.set('');
    if (!user?.publicKey) {
      this.keyError.set(this.language.translate('auth.account.noPublicKey'));
      return;
    }
    const copied = await copyText(user.publicKey);
    if (copied) {
      this.keyNotice.set(this.language.translate('auth.account.publicKeyCopied'));
    } else {
      this.keyError.set(this.language.translate('auth.account.clipboardAccessFailed'));
    }
  }

  /**
   * Copy the private key so it can be moved to another device.
   *
   * Only a pair that matches the backend public key is returned by
   * `loadKeyPair`, so a stale key from an old install is never exported.
   */
  async copyPrivateKey(): Promise<void> {
    const user = this.user();
    this.keyNotice.set('');
    this.keyError.set('');
    if (!user) {
      return;
    }
    try {
      const pair = await loadKeyPair(user.id, user.publicKey);
      if (!pair) {
        this.keyError.set(this.language.translate('auth.account.noMatchingPrivateKey'));
        return;
      }
      const copied = await copyText(pair.privateKeyPem);
      if (copied) {
        this.keyNotice.set(this.language.translate('auth.account.privateKeyCopied'));
      } else {
        this.keyError.set(this.language.translate('auth.account.clipboardUnavailable'));
      }
    } catch (err: unknown) {
      this.keyError.set(
        this.language.errorMessage(err, 'errors.client.privateKeyReadFailed'),
      );
    }
  }

  /**
   * Store a pasted private key in IndexedDB after proving that it belongs to
   * the public key the backend holds for this account.
   *
   * Deriving the public half means a mistyped or wrong-account key is rejected
   * instead of being stored and silently failing to decrypt every message.
   */
  async importPrivateKey(): Promise<void> {
    const user = this.user();
    if (!user) {
      return;
    }
    const pem = this.importKeyControl.value.trim();
    this.importKeyNotice.set('');
    this.importKeyError.set('');

    if (!pem) {
      this.importKeyError.set(this.language.translate('auth.account.pasteKeyFirst'));
      return;
    }
    if (!pem.includes('BEGIN PRIVATE KEY')) {
      this.importKeyError.set(this.language.translate('auth.account.invalidPemFormat'));
      return;
    }

    this.importingKey.set(true);
    try {
      let publicKeyPem: string;
      try {
        publicKeyPem = await this.encryption.derivePublicKeyPem(pem);
      } catch {
        throw new Error('That is not a valid RSA private key.');
      }

      if (!publicKeysMatch(publicKeyPem, user.publicKey)) {
        throw new LocalizedError(this.language.translate('auth.account.privateKeyMismatch'));
      }

      await saveKeyPair(user.id, publicKeyPem, pem);
      this.importKeyControl.setValue('');
      await this.refreshKeyStatus(user);
      this.importKeyNotice.set(
        this.language.translate('auth.account.privateKeySavedNotice'),
      );
    } catch (err: unknown) {
      this.importKeyError.set(
        this.language.errorMessage(err, 'errors.client.privateKeyImportFailed'),
      );
    } finally {
      this.importingKey.set(false);
    }
  }

  requestRegenerate(): void {
    this.keyError.set('');
    this.keyNotice.set('');
    this.confirmRegenerate.set(true);
  }

  cancelRegenerate(): void {
    this.confirmRegenerate.set(false);
  }

  statusClass(status: string): string {
    return 'badge ' + status;
  }

  toggleEdit(): void {
    this.editing.set(!this.editing());
    if (!this.editing()) {
      this.form.patchValue({
        username: this.user()?.username,
        password: '',
      });
    }
  }

  ngOnDestroy(): void {
    this.routerSub.unsubscribe();
  }
}
