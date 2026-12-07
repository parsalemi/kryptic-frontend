import { Component, inject, OnInit } from '@angular/core';
import { Router } from '@angular/router';
import { AuthService } from '../../../core/services/auth.service';
import { UserService } from '../../../core/services/user.service';

/**
 * Account page — shows the authenticated user's profile.
 * Loaded after login. Fetches the user profile from GET /api/users/me
 * using the stored access token.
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
      const user = await this.userService.me();
      if (!user) {
        throw new Error('No user data returned from server');
      }
      this.user = user;
    } catch (err: any) {
      this.error = err?.message || 'Unable to load account. Please log in again.';
      // If we can't load the profile, the session may be invalid — go to login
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
