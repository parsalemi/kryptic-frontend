import { Component, inject, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import { AuthService } from '../../core/services/auth.service';
import { LanguageService } from '../../core/services/language.service';
import { UserService } from '../../core/services/user.service';
import { User } from '../../core/models/user';
import { isLanguageId } from '../../core/i18n/languages';

/**
 * Settings hub: entry points for account management, appearance/motion
 * preferences and the interface language. Account editing stays on
 * `/account`; theming, backgrounds, and animation live on
 * `/settings/preferences`. Language is a per-browser preference applied to the
 * same routes without changing the URL.
 */
@Component({
  selector: 'app-settings',
  standalone: true,
  imports: [RouterLink, TranslocoPipe],
  templateUrl: './settings.html',
  styleUrl: './settings.scss',
})
export class SettingsPage implements OnInit {
  private readonly userService = inject(UserService);
  private readonly languageService = inject(LanguageService);
  readonly auth = inject(AuthService);

  /** Cached or freshly fetched profile, used for the account badge. */
  readonly user = signal<User | null>(null);

  /** Supported languages and the active language id. */
  readonly languages = this.languageService.languages;
  readonly language = this.languageService.language;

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

  /** Persist and apply a language picked from the selector. */
  changeLanguage(event: Event): void {
    const value = (event.target as HTMLSelectElement | null)?.value;
    if (isLanguageId(value)) {
      void this.languageService.setLanguage(value);
    }
  }
}
