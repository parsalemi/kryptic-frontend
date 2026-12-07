import { Component, inject, OnInit } from '@angular/core';
import { Router } from '@angular/router';
import { AuthService } from '../../../core/services/auth.service';
import { UserService } from '../../../core/services/user.service';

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
      this.user = await this.userService.me();
    } catch (err: any) {
      this.error = err?.message || 'Unable to load account.';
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
