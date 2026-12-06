import { Component, inject } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router } from '@angular/router';
import { EncryptionService } from '../../../core/services/encryption.service';
import { AuthService } from '../../../core/services/auth.service';
import { saveKeyPair } from '../../../core/storage/indexed-db';

/**
 * Register page.
 * Generates an RSA key pair client-side (private key never leaves the
 * browser), persists it in IndexedDB, and sends the public key to the
 * backend at registration so other users can encrypt messages for us.
 */
@Component({
  selector: 'app-register',
  standalone: true,
  imports: [ReactiveFormsModule],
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
    { validators: this.passwordsMatch },
  );

  protected error = '';
  protected loading = false;

  private passwordsMatch(group: any) {
    const p = group.get('password')?.value;
    const c = group.get('confirmPassword')?.value;
    return p === c ? null : { mismatch: true };
  }

  get passwordMismatch(): boolean {
    return !!(
      this.form.hasError('mismatch') && this.form.get('confirmPassword')?.touched
    );
  }

  async submit(): Promise<void> {
    this.error = '';
    this.loading = true;
    try {
      if (this.form.invalid) {
        this.form.markAllAsTouched();
        return;
      }

      // Generate the RSA key pair; only the public key is sent to the server.
      const { publicKeyPem, privateKeyPem } = await this.encryption.generateKeyPair();
      await saveKeyPair(publicKeyPem, privateKeyPem);

      await this.auth.register({
        username: this.form.value.username!,
        email: this.form.value.email!,
        password: this.form.value.password!,
        public_key: publicKeyPem,
      });

      await this.router.navigateByUrl('/conversations');
    } catch (err: any) {
      this.error = err?.message || 'Registration failed. Please try again.';
    } finally {
      this.loading = false;
    }
  }
}
