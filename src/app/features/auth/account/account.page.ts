import { Component, inject, OnInit } from '@angular/core';
import { Router } from '@angular/router';
import { AuthService } from '../../../core/services/auth.service';
import { UserService } from '../../../core/services/user.service';

/**
 * Account page — shows the authenticated user's profile.
 *
 * Loaded after login. Shows the user profile cached in AuthService (set during
 * login) so the page renders instantly without waiting for a second API call.
 * Falls back to GET /api/users/me if the cached profile is missing.
 */
@Component({
  selector: 'app-account',
  standalone: true,
  imports: [],
  templateUrl: './account.html',
  styleUrl: './account.scss',
})
export class AccountPage implements OnInit {
  private readonly auth = inject(AuthService);
  private readonly userService = inject(UserService);
  private readonly router = inject(Router);

  protected user: any = null;
  protected loading = true;
  protected error = '';

  async ngOnInit(): Promise<void> {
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

  async logout(): Promise<void> {
    await this.auth.logout().catch(() => {
      /* best-effort */
    });
    await this.router.navigateByUrl('/login');
  }

  statusClass(status: string): string {
    return 'badge ' + status;
  }
}
