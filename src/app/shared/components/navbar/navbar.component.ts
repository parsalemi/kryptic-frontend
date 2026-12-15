import { Component, computed, inject } from '@angular/core';
import { Router, RouterLink, RouterLinkActive } from '@angular/router';
import { AuthService } from '../../../core/services/auth.service';
import { AvatarComponent } from '../avatar/avatar.component';

@Component({
  selector: 'app-navbar',
  standalone: true,
  imports: [RouterLink, RouterLinkActive, AvatarComponent],
  templateUrl: './navbar.html',
  styleUrl: './navbar.scss',
})
export class NavbarComponent {
  readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  /** Accessible name for the avatar link, which hides its text on phones. */
  readonly accountLabel = computed(() => {
    const username = this.auth.user()?.username;
    return username ? `Account: ${username}` : 'Account';
  });

  constructor() {
    // The navbar shows the account avatar on every page. Login already fills
    // the signal, but after a reload it is empty until a page asks for it.
    if (this.auth.isAuthenticated() && !this.auth.user()) {
      void this.auth.me().catch(() => {
        /* keep the generic account icon when the profile cannot be loaded */
      });
    }
  }

  async logout(): Promise<void> {
    await this.auth.logout().catch(() => {
      /* best-effort */
    });
    await this.router.navigateByUrl('/login');
  }
}
