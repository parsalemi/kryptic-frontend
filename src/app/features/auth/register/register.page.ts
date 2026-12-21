import { Component, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { AbstractControl, ValidationErrors } from '@angular/forms';
import { TranslocoPipe } from '@jsverse/transloco';
import { EncryptionService } from '../../../core/services/encryption.service';
import { AuthService } from '../../../core/services/auth.service';
import { LanguageService } from '../../../core/services/language.service';
import { saveKeyPair } from '../../../core/storage/indexed-db';
import { TwoFactorSetup } from '../../../core/models/user';
import { TwoFactorSetupComponent } from '../two-factor-setup/two-factor-setup.component';
import { RecoveryCodesComponent } from '../recovery-codes/recovery-codes.component';

type RegisterStep = 'details' | 'setup' | 'recovery';

/**
 * Registration page.
 *
 * Generates the RSA key pair client-side. Only the public key is sent to the
 * backend; the private key is persisted in IndexedDB keyed by the new user id
 * so it survives refreshes and never collides with another local account.
 *
 * After the username and password are accepted, the user must scan the
 * authenticator QR code (or enter the shown key manually) and confirm a code
 * before the account can be used.
 */
@Component({
  selector: 'app-register',
  standalone: true,
  imports: [
    ReactiveFormsModule,
    RouterLink,
    TwoFactorSetupComponent,
    RecoveryCodesComponent,
    TranslocoPipe,
  ],
  templateUrl: './register.html',
  styleUrl: './register.scss',
})
export class RegisterPage {
  private readonly fb = inject(FormBuilder);
  private readonly encryption = inject(EncryptionService);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly language = inject(LanguageService);

  protected readonly form = this.fb.group(
    {
      username: ['', [Validators.required, Validators.minLength(3), Validators.maxLength(50)]],
      password: ['', [Validators.required, Validators.minLength(8)]],
      confirmPassword: ['', Validators.required],
    },
    { validators: this.passwordsMatch.bind(this) },
  );

  protected readonly step = signal<RegisterStep>('details');
  protected readonly error = signal<string>('');
  protected readonly setupError = signal<string>('');
  protected readonly loading = signal<boolean>(false);
  protected readonly verifying = signal<boolean>(false);

  /** Enrolment material returned by the backend after the details step. */
  protected readonly twoFactor = signal<TwoFactorSetup | null>(null);
  protected readonly registeredUsername = signal<string>('');
  /** One-time backup codes handed back when enrolment completes. */
  protected readonly recoveryCodes = signal<string[]>([]);
  private challengeToken = '';

  passwordsMatch(group: AbstractControl): ValidationErrors | null {
    const password = group.get('password')?.value;
    const confirmPassword = group.get('confirmPassword')?.value;
    return password === confirmPassword ? null : { mismatch: true };
  }

  get passwordMismatch(): boolean {
    return !!(
      this.form.hasError('mismatch') && this.form.get('confirmPassword')?.touched
    );
  }

  async submit(): Promise<void> {
    this.error.set('');
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }

    this.loading.set(true);
    try {
      const username = this.form.value.username!.trim();
      const { publicKeyPem, privateKeyPem } = await this.encryption.generateKeyPair();

      const result = await this.auth.register({
        username,
        password: this.form.value.password!,
        public_key: publicKeyPem,
      });

      // IndexedDB by user id: two accounts in the same browser keep their keys.
      await saveKeyPair(result.user.id, publicKeyPem, privateKeyPem);

      this.challengeToken = result.challengeToken;
      this.twoFactor.set(result.twoFactor);
      this.registeredUsername.set(result.user.username);
      this.step.set('setup');
    } catch (err: unknown) {
      this.error.set(this.language.errorMessage(err, 'errors.client.registrationFailed'));
    } finally {
      this.loading.set(false);
    }
  }

  async confirmTwoFactor(code: string): Promise<void> {
    this.setupError.set('');
    this.verifying.set(true);
    try {
      const { user, recoveryCodes } = await this.auth.enableTwoFactor(
        this.challengeToken,
        code,
      );
      await this.auth.ensureEncryptionKey(user);
      this.challengeToken = '';
      this.twoFactor.set(null);
      this.recoveryCodes.set(recoveryCodes);
      this.step.set('recovery');
    } catch (err: unknown) {
      this.setupError.set(this.language.errorMessage(err, 'errors.client.verifyCodeRetry'));
    } finally {
      this.verifying.set(false);
    }
  }

  /** Called once the user confirms the backup codes are saved. */
  async finishRegistration(): Promise<void> {
    this.recoveryCodes.set([]);
    await this.router.navigate(['/conversations']);
  }
}
