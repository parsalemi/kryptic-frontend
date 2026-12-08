import { Component, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { AbstractControl, ValidationErrors } from '@angular/forms';
import { EncryptionService } from '../../../core/services/encryption.service';
import { AuthService } from '../../../core/services/auth.service';
import { saveKeyPair } from '../../../core/storage/indexed-db';

/**
 * Registration page.
 *
 * Generates the RSA key pair client-side. Only the public key is sent to the
 * backend; the private key is persisted in IndexedDB keyed by the new user id
 * so it survives refreshes and never collides with another local account.
 */
@Component({
  selector: 'app-register',
  standalone: true,
  imports: [ReactiveFormsModule, RouterLink],
  templateUrl: './register.html',
  styleUrl: './register.scss',
})
export class RegisterPage {
  private readonly fb = inject(FormBuilder);
  private readonly encryption = inject(EncryptionService);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  protected readonly form = this.fb.group(
    {
      username: ['', [Validators.required, Validators.minLength(3), Validators.maxLength(50)]],
      email: ['', [Validators.required, Validators.email]],
      password: ['', [Validators.required, Validators.minLength(8)]],
      confirmPassword: ['', Validators.required],
    },
    { validators: this.passwordsMatch.bind(this) },
  );

  protected readonly error = signal<string>('');
  protected readonly loading = signal<boolean>(false);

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
      const { publicKeyPem, privateKeyPem } = await this.encryption.generateKeyPair();

      const user = await this.auth.register({
        username: this.form.value.username!,
        email: this.form.value.email!,
        password: this.form.value.password!,
        public_key: publicKeyPem,
      });

      // IndexedDB by user id: two accounts in the same browser keep their keys.
      await saveKeyPair(user.id, publicKeyPem, privateKeyPem);

      // Backend returns { user } only (no tokens), so redirect to login.
      await this.router.navigateByUrl('/login');
    } catch (err: unknown) {
      this.error.set(
        err instanceof Error ? err.message : 'Registration failed. Please try again.',
      );
    } finally {
      this.loading.set(false);
    }
  }
}
