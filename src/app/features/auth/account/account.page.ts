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

  protected readonly recoveryForm = this.fb.group({
    password: ['', [Validators.required, Validators.minLength(8)]],
  });

  protected readonly user: WritableSignal<User | null> = signal<User | null>(null);
  protected readonly loading: WritableSignal<boolean> = signal<boolean>(false);
  protected readonly error: WritableSignal<string> = signal<string>('');
  protected readonly saving: WritableSignal<boolean> = signal<boolean>(false);
  protected readonly editing: WritableSignal<boolean> = signal<boolean>(false);

  protected readonly avatars = AVATAR_OPTIONS;
  protected readonly selectedAvatar = computed<AvatarId | null>(
    () => this.user()?.avatarId ?? null,
  );
  protected readonly avatarPickerOpen: WritableSignal<boolean> = signal<boolean>(false);
  protected readonly avatarSaving: WritableSignal<boolean> = signal<boolean>(false);
  protected readonly avatarNotice: WritableSignal<string> = signal<string>('');
  protected readonly avatarError: WritableSignal<string> = signal<string>('');

  protected readonly keyPresent: WritableSignal<boolean> = signal<boolean>(false);
  protected readonly keyFingerprint: WritableSignal<string> = signal<string>('');
  protected readonly regeneratingKey: WritableSignal<boolean> = signal<boolean>(false);
  protected readonly confirmRegenerate: WritableSignal<boolean> = signal<boolean>(false);
  protected readonly keyNotice: WritableSignal<string> = signal<string>('');
  protected readonly keyError: WritableSignal<string> = signal<string>('');

  protected readonly recoveryRemaining: WritableSignal<number | null> = signal<number | null>(null);
  protected readonly unusedLabel = computed(() => {
    const remaining = this.recoveryRemaining();
    if (remaining === null) {
      return '';
    }
    return this.language.translate('auth.account.unusedCount', {
      count: this.language.formatNumber(remaining),
    });
  });
  protected readonly recoveryCodes: WritableSignal<string[]> = signal<string[]>([]);
  protected readonly confirmRegenerateRecovery: WritableSignal<boolean> = signal<boolean>(false);
  protected readonly regeneratingRecovery: WritableSignal<boolean> = signal<boolean>(false);
  protected readonly recoveryNotice: WritableSignal<string> = signal<string>('');
  protected readonly recoveryError: WritableSignal<string> = signal<string>('');

  protected readonly importKeyControl = new FormControl('', { nonNullable: true });
  protected readonly importingKey: WritableSignal<boolean> = signal<boolean>(false);
  protected readonly importKeyNotice: WritableSignal<string> = signal<string>('');
  protected readonly importKeyError: WritableSignal<string> = signal<string>('');

  async ngOnInit(): Promise<void> {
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

  openAvatarPicker(): void {
    this.avatarError.set('');
    this.avatarPickerOpen.set(true);
  }

  closeAvatarPicker(): void {
    this.avatarPickerOpen.set(false);
  }

  @HostListener('document:keydown.escape')
  protected handleEscape(): void {
    if (this.avatarPickerOpen()) {
      this.closeAvatarPicker();
    }
  }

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

  private async refreshKeyStatus(user: User): Promise<void> {
    this.keyFingerprint.set(await this.encryption.fingerprint(user.publicKey));
    if (!user.publicKey) {
      this.keyPresent.set(false);
      return;
    }
    const pair = await loadKeyPair(user.id, user.publicKey);
    this.keyPresent.set(!!pair);
  }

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

  finishRecoveryCodes(): void {
    this.recoveryCodes.set([]);
  }

  async regenerateKeyPair(): Promise<void> {
    const user = this.user();
    if (!user || this.regeneratingKey()) {
      return;
    }

    this.regeneratingKey.set(true);
    this.keyError.set('');
    this.keyNotice.set('');

    const previous = await loadKeyPair(user.id);

    try {
      const { publicKeyPem, privateKeyPem } = await this.encryption.generateKeyPair();
      await saveKeyPair(user.id, publicKeyPem, privateKeyPem);

      const updated = await this.userService.updateProfile({ public_key: publicKeyPem });
      if (!updated) {
        throw new Error('The server did not return the updated profile.');
      }

      await removeLegacyKeyPair(previous?.publicKeyPem ?? user.publicKey);

      this.user.set(updated);
      this.auth.setUser(updated);
      this.keyPresent.set(true);
      this.confirmRegenerate.set(false);
      this.keyNotice.set(this.language.translate('auth.account.newKeyPairNotice'));
      await this.refreshKeyStatus(updated);
    } catch (err: unknown) {
      try {
        if (previous) {
          await saveKeyPair(user.id, previous.publicKeyPem, previous.privateKeyPem);
        } else {
          await removeKeyPair(user.id);
        }
      } catch {
      }
      this.keyError.set(this.language.errorMessage(err, 'errors.client.newKeyPairFailed'));
      await this.refreshKeyStatus(user);
    } finally {
      this.regeneratingKey.set(false);
    }
  }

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
