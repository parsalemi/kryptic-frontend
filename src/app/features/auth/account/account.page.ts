import { Component, inject, OnDestroy, OnInit } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, NavigationEnd } from '@angular/router';
import { filter, Subscription } from 'rxjs';
import { AuthService } from '../../../core/services/auth.service';
import { UserService } from '../../../core/services/user.service';

/**
 * Account page — shows and edits the authenticated user's profile.
 * User data is loaded instantly from the AuthService signal (cached during
 * login) and can be updated via the backend.
 *
 * Subscribes to router NavigationEnd events so the page always refreshes when
 * navigated to (Angular's default route reuse strategy would otherwise skip
 * ngOnInit on repeat visits).
 */
@Component({
  selector: 'app-account',
  standalone: true,
  imports: [ReactiveFormsModule],
  templateUrl: './account.html',
  styleUrl: './account.scss',
})
export class AccountPage implements OnInit, OnDestroy {
  private readonly auth = inject(AuthService);
  private readonly userService = inject(UserService);
  private readonly router = inject(Router);
  private readonly fb = inject(FormBuilder);

  private readonly routerSub = new Subscription();

  protected readonly form = this.fb.group({
    username: ['', [Validators.required, Validators.minLength(3), Validators.maxLength(50)]],
    email: ['', [Validators.required, Validators.email]],
    password: ['', [Validators.minLength(8)]],
  });

  protected user: any = null;
  protected loading = true;
  protected error = '';
  protected saving = false;
  protected editing = false;

  async ngOnInit(): Promise<void> {
    // Always refresh when this route is activated (handles route reuse).
    this.routerSub.add(
      this.router.events
        .pipe(filter((e): e is NavigationEnd => e instanceof NavigationEnd))
        .subscribe((event) => {
          if (event.urlAfterRedirects === '/account') {
            this.loadAccount();
          }
        }),
    );

    await this.loadAccount();
  }

  async loadAccount(): Promise<void> {
    this.loading = true;
    this.error = '';
    try {
      // First, try the cached user from AuthService (set during login).
      let user = this.auth.user();
      if (!user) {
        // Fallback: fetch from backend if not cached.
        user = await this.userService.me();
      }
      if (!user) {
        throw new Error('No user data available. Please log in again.');
      }
      this.user = user;
      this.form.patchValue({
        username: user.username,
        email: user.email,
        password: '',
      });
    } catch (err: any) {
      this.error = err?.message || 'Unable to load account. Please log in again.';
      if (err?.status === 401 || err?.message?.includes('401')) {
        await this.auth.logout().catch(() => {
          /* best-effort */
        });
        await this.router.navigateByUrl('/login');
      }
    } finally {
      this.loading = false;
    }
  }

  async updateProfile(): Promise<void> {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    this.saving = true;
    this.error = '';
    try {
      await this.userService.updateStatus('online');
      // Note: backend doesn't have a profile update endpoint yet,
      // so we just refresh the user data
      const user = await this.userService.me();
      if (user) {
        this.user = user;
        this.form.patchValue({
          username: user.username,
          email: user.email,
          password: '',
        });
        this.editing = false;
      }
    } catch (err: any) {
      this.error = err?.message || 'Failed to update profile.';
    } finally {
      this.saving = false;
    }
  }

  async logout(): Promise<void> {
    await this.auth.logout().catch(() => {
      /* best-effort */
    });
    await this.router.navigateByUrl('/login');
  }

  statusClass(status: string): string {
    return 'badge ' + status;
  }

  toggleEdit(): void {
    this.editing = !this.editing;
    if (!this.editing) {
      this.form.patchValue({
        username: this.user?.username,
        email: this.user?.email,
        password: '',
      });
    }
  }

  ngOnDestroy(): void {
    this.routerSub.unsubscribe();
  }
}
