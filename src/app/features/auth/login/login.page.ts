import { Component, inject } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { AuthService } from '../../../core/services/auth.service';

@Component({
  selector: 'app-login',
  standalone: true,
  imports: [ReactiveFormsModule, RouterLink],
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
    console.log('[LoginPage.submit] Form submitted');
    this.error = '';
    this.loading = true;
    try {
      if (this.form.invalid) {
        console.log('[LoginPage.submit] Form invalid');
        this.form.markAllAsTouched();
        return;
      }
      console.log('[LoginPage.submit] Calling auth.login');
      await this.auth.login({
        email: this.form.value.email!,
        password: this.form.value.password!,
      });
      console.log('[LoginPage.submit] auth.login succeeded, navigating to /account');
      const navResult = await this.router.navigateByUrl('/account');
      console.log('[LoginPage.submit] Navigation result:', navResult);
    } catch (err: any) {
      console.log('[LoginPage.submit] Error:', err?.message);
      this.error = err?.message || 'Login failed. Please try again.';
    } finally {
      this.loading = false;
      console.log('[LoginPage.submit] Done, loading=false');
    }
  }
}
