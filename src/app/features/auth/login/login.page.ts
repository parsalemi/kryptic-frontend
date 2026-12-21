import { Component, inject, signal } from '@angular/core';
import { FormBuilder, FormsModule, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import { AuthService, LoginOutcome } from '../../../core/services/auth.service';
import { LanguageService } from '../../../core/services/language.service';
import { TwoFactorSetup, User } from '../../../core/models/user';
import { TwoFactorSetupComponent } from '../two-factor-setup/two-factor-setup.component';
import { RecoveryCodesComponent } from '../recovery-codes/recovery-codes.component';

type LoginStep = 'credentials' | 'code' | 'setup' | 'recovery';

/**
 * Login page: username + password, then a mandatory authenticator code.
 *
 * State is exposed as Angular Signals so templates update reactively.
 */
@Component({
  selector: 'app-login',
  standalone: true,
  imports: [
    ReactiveFormsModule,
    FormsModule,
    RouterLink,
    TwoFactorSetupComponent,
    RecoveryCodesComponent,
    TranslocoPipe,
  ],
  templateUrl: './login.html',
  styleUrl: './login.scss',
})
export class LoginPage {
  private readonly fb = inject(FormBuilder);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly language = inject(LanguageService);

  protected readonly form = this.fb.group({
    username: ['', [Validators.required]],
    password: ['', [Validators.required, Validators.minLength(8)]],
  });

  protected readonly step = signal<LoginStep>('credentials');
  protected readonly error = signal<string>('');
  protected readonly loading = signal<boolean>(false);
  protected readonly verifying = signal<boolean>(false);

  protected readonly twoFactor = signal<TwoFactorSetup | null>(null);
  protected readonly setupUsername = signal('');
  protected readonly code = signal('');
  /** First backup codes, shown after completing an unfinished enrolment. */
  protected readonly recoveryCodes = signal<string[]>([]);

  private challengeToken = '';

  async submit(): Promise<void> {
    this.error.set('');
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }

    this.loading.set(true);
    try {
      const outcome = await this.auth.login({
        username: this.form.value.username!.trim(),
        password: this.form.value.password!,
      });
      await this.handleOutcome(outcome);
    } catch (err: unknown) {
      this.error.set(this.language.errorMessage(err, 'errors.client.loginFailed'));
    } finally {
      this.loading.set(false);
    }
  }

  async submitCode(): Promise<void> {
    const code = this.code();
    if (code.length !== 6 || this.verifying()) {
      return;
    }

    this.error.set('');
    this.verifying.set(true);
    try {
      const { user } = await this.auth.verifyTwoFactor(this.challengeToken, code);
      await this.finishLogin(user);
    } catch (err: unknown) {
      this.error.set(this.language.errorMessage(err, 'errors.client.invalidCodeRetry'));
    } finally {
      this.verifying.set(false);
    }
  }

  async confirmSetup(code: string): Promise<void> {
    this.error.set('');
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
      this.error.set(this.language.errorMessage(err, 'errors.client.verifyCodeRetry'));
    } finally {
      this.verifying.set(false);
    }
  }

  /** Called once the user confirms the backup codes are saved. */
  async finishSetup(): Promise<void> {
    this.recoveryCodes.set([]);
    await this.router.navigate(['/conversations']);
  }

  backToCredentials(): void {
    this.challengeToken = '';
    this.code.set('');
    this.error.set('');
    this.twoFactor.set(null);
    this.step.set('credentials');
  }

  onCodeInput(event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    this.code.set(value.replace(/\D/g, '').slice(0, 6));
  }

  private async handleOutcome(outcome: LoginOutcome): Promise<void> {
    switch (outcome.kind) {
      case 'tokens':
        await this.finishLogin(outcome.user);
        return;
      case '2fa':
        this.challengeToken = outcome.challengeToken;
        this.code.set('');
        this.step.set('code');
        return;
      case 'setup':
        this.challengeToken = outcome.challengeToken;
        this.twoFactor.set(outcome.twoFactor);
        this.setupUsername.set(outcome.user.username);
        this.step.set('setup');
        return;
    }
  }

  private async finishLogin(user: User): Promise<void> {
    await this.auth.ensureEncryptionKey(user);
    this.challengeToken = '';
    await this.router.navigate(['/conversations']);
  }
}
