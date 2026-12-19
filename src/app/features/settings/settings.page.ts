import { Component, inject, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AuthService } from '../../core/services/auth.service';
import { UserService } from '../../core/services/user.service';
import { User } from '../../core/models/user';

/**
 * Settings hub: entry points for account management and appearance/motion
 * preferences. Account editing stays on `/account`; theming, backgrounds, and
 * animation live on `/settings/preferences`.
 */
@Component({
  selector: 'app-settings',
  standalone: true,
  imports: [RouterLink],
  templateUrl: './settings.html',
  styleUrl: './settings.scss',
})
export class SettingsPage implements OnInit {
  private readonly userService = inject(UserService);
  readonly auth = inject(AuthService);

  /** Cached or freshly fetched profile, used for the account badge. */
  readonly user = signal<User | null>(null);

  async ngOnInit(): Promise<void> {
    const cached = this.auth.user();
    if (cached) {
      this.user.set(cached);
      return;
    }
    try {
      this.user.set(await this.userService.me());
    } catch {
      /* the badge is optional; the page still works without it */
    }
  }
}
