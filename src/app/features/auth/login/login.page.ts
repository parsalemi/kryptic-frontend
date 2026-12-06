import { Component, inject } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router } from '@angular/router';
import { AuthService } from '../../../core/services/auth.service';

/**
 * Login page.
 * Authenticates with email + password. Access/refresh tokens are stored by
 * AuthService; the RSA private key (if any) was already persisted at
 * registration and stays in IndexedDB.
 */
@Component({
  selector: 'app-login',
  standalone: true,
  imports: [ReactiveFormsModule],
  templateUrl: './login.html',
  styleUrl: './login.scss',
})
export class LoginPage {
  private readonly fb = inject(FormBuilder);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  protected readonly form = this.fb.group({
    email: ['', [Validators.required, Validators.email]],
    password: ['', [Validators.required, Validators.minLength(8)]],
  });

  protected error = '';
  protected loading = false;

  async submit(): Promise<void> {
    this.error = '';
    this.loading = true;
    try {
      if (this.form.invalid) {
        this.form.markAllAsTouched();
        return;
      }
      await this.auth.login({
        email: this.form.value.email!,
        password: this.form.value.password!,
      });
      await this.router.navigateByUrl('/conversations');
    } catch (err: any) {
      this.error = err?.message || 'Login failed. Please try again.';
    } finally {
      this.loading = false;
    }
  }
}
