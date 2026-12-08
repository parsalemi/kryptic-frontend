import { Component, inject, OnDestroy, OnInit, signal, WritableSignal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, NavigationEnd } from '@angular/router';
import { filter, Subscription } from 'rxjs';
import { AuthService } from '../../../core/services/auth.service';
import { UserService } from '../../../core/services/user.service';
import { User } from '../../../core/models/user';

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
      // First, try the cached user from AuthService (set during login).
      let user = this.auth.user();
      if (!user) {
        // Fallback: fetch from backend if not cached.
        user = await this.userService.me();
      }
      if (!user) {
        throw new Error('No user data available. Please log in again.');
      }
      this.user.set(user);
      this.form.patchValue({
        username: user.username,
        email: user.email,
        password: '',
      });
    } catch (err: unknown) {
      this.error.set(
        err instanceof Error ? err.message : 'Unable to load account. Please log in again.',
      );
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
      const email = this.form.value.email?.trim();
      const password = this.form.value.password?.trim();

      const updated = await this.userService.updateProfile({
        ...(username ? { username } : {}),
        ...(email ? { email } : {}),
        ...(password ? { password } : {}),
      });

      if (!updated) {
        throw new Error('Profile update returned no user.');
      }

      this.user.set(updated);
      this.auth.setUser(updated);
      this.form.patchValue({
        username: updated.username,
        email: updated.email,
        password: '',
      });
      this.editing.set(false);
    } catch (err: unknown) {
      this.error.set(err instanceof Error ? err.message : 'Failed to update profile.');
    } finally {
      this.saving.set(false);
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
    this.editing.set(!this.editing());
    if (!this.editing()) {
      this.form.patchValue({
        username: this.user()?.username,
        email: this.user()?.email,
        password: '',
      });
    }
  }

  ngOnDestroy(): void {
    this.routerSub.unsubscribe();
  }
}
