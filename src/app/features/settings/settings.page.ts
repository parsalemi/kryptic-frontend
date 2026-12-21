import { Component, inject, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import { AuthService } from '../../core/services/auth.service';
import { LanguageService } from '../../core/services/language.service';
import { UserService } from '../../core/services/user.service';
import { User } from '../../core/models/user';
import { isLanguageId } from '../../core/i18n/languages';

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

  readonly user = signal<User | null>(null);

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
    }
  }

  changeLanguage(event: Event): void {
    const value = (event.target as HTMLSelectElement | null)?.value;
    if (isLanguageId(value)) {
      void this.languageService.setLanguage(value);
    }
  }
}
