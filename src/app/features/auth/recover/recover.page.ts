import { Component, inject, signal } from '@angular/core';
import {
  AbstractControl,
  FormBuilder,
  ReactiveFormsModule,
  ValidationErrors,
  Validators,
} from '@angular/forms';
import { RouterLink } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import { AuthService } from '../../../core/services/auth.service';
import { LanguageService } from '../../../core/services/language.service';

type RecoverStep = 'identify' | 'password' | 'done';

@Component({
  selector: 'app-recover',
  standalone: true,
  imports: [ReactiveFormsModule, RouterLink, TranslocoPipe],
  templateUrl: './recover.html',
  styleUrl: './recover.scss',
})
export class RecoverPage {
  private readonly fb = inject(FormBuilder);
  private readonly auth = inject(AuthService);
  private readonly language = inject(LanguageService);

  protected readonly identifyForm = this.fb.group({
    username: [
      '',
      [Validators.required, Validators.minLength(3), Validators.maxLength(50)],
    ],
    recoveryCode: ['', [Validators.required, Validators.maxLength(64)]],
  });

  protected readonly passwordForm = this.fb.group(
    {
      password: ['', [Validators.required, Validators.minLength(8)]],
      confirmPassword: ['', Validators.required],
    },
    { validators: this.passwordsMatch.bind(this) },
  );

  protected readonly step = signal<RecoverStep>('identify');
  protected readonly loading = signal<boolean>(false);
  protected readonly error = signal<string>('');
  protected readonly username = signal<string>('');

  private resetToken = '';

  passwordsMatch(group: AbstractControl): ValidationErrors | null {
    const password = group.get('password')?.value;
    const confirmPassword = group.get('confirmPassword')?.value;
    return password === confirmPassword ? null : { mismatch: true };
  }

  get passwordMismatch(): boolean {
    return !!(
      this.passwordForm.hasError('mismatch') &&
      this.passwordForm.get('confirmPassword')?.touched
    );
  }

  async verifyCode(): Promise<void> {
    this.error.set('');
    if (this.identifyForm.invalid) {
      this.identifyForm.markAllAsTouched();
      return;
    }

    this.loading.set(true);
    try {
      const username = this.identifyForm.value.username!.trim();
      const code = this.identifyForm.value.recoveryCode!.trim();
      this.resetToken = await this.auth.verifyRecoveryCode(username, code);
      this.username.set(username);
      this.error.set('');
      this.step.set('password');
    } catch (err: unknown) {
      this.error.set(this.language.errorMessage(err, 'errors.backend.invalidRecovery'));
    } finally {
      this.loading.set(false);
    }
  }

  async resetPassword(): Promise<void> {
    this.error.set('');
    if (this.passwordForm.invalid) {
      this.passwordForm.markAllAsTouched();
      return;
    }

    this.loading.set(true);
    try {
      await this.auth.resetPassword(
        this.resetToken,
        this.passwordForm.value.password!,
      );
      this.resetToken = '';
      this.passwordForm.reset();
      this.step.set('done');
    } catch (err: unknown) {
      this.error.set(this.language.errorMessage(err, 'errors.client.passwordResetFailed'));
    } finally {
      this.loading.set(false);
    }
  }

  startOver(): void {
    this.resetToken = '';
    this.error.set('');
    this.identifyForm.reset();
    this.passwordForm.reset();
    this.step.set('identify');
  }
}
