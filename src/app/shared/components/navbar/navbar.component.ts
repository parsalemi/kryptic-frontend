import { Component, inject } from '@angular/core';
import { Router, RouterLink, RouterLinkActive } from '@angular/router';
import { AuthService } from '../../../core/services/auth.service';
import { SocketService } from '../../../core/services/socket.service';

/**
 * Top navigation bar.
 * Shows auth-aware links and logs the user out (clearing tokens and the
 * socket connection).
 */
@Component({
  selector: 'app-navbar',
  standalone: true,
  imports: [RouterLink, RouterLinkActive],
  templateUrl: './navbar.html',
  styleUrl: './navbar.scss',
})
export class NavbarComponent {
  private readonly auth = inject(AuthService);
  private readonly socket = inject(SocketService);
  private readonly router = inject(Router);

  isAuthenticated(): boolean {
    return this.auth.isAuthenticated();
  }

  async logout(): Promise<void> {
    await this.auth.logout().catch(() => {
      /* best-effort logout */
    });
    this.socket.disconnect();
    await this.router.navigateByUrl('/login');
  }
}
