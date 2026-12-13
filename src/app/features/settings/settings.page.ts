import { Component, inject, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AuthService } from '../../core/services/auth.service';
import { BackgroundService } from '../../core/services/background.service';
import { UserService } from '../../core/services/user.service';
import { User } from '../../core/models/user';
import {
  THEMES,
  ThemeId,
  ThemeOption,
  ThemeService,
} from '../../core/services/theme.service';
import {
  buildContrastReport,
  ContrastReport,
  formatRatio,
} from '../../core/utils/contrast';

/**
 * Settings hub: account entry point and appearance (theme) picker.
 *
 * `/account` still owns profile/security management; this page hosts the link
 * so the navbar only needs a single entry point.
 */
@Component({
  selector: 'app-settings',
  standalone: true,
  imports: [RouterLink],
  templateUrl: './settings.html',
  styleUrl: './settings.scss',
})
export class SettingsPage implements OnInit {
  private readonly themeService = inject(ThemeService);
  private readonly backgroundService = inject(BackgroundService);
  private readonly userService = inject(UserService);
  readonly auth = inject(AuthService);

  /** Cached or freshly fetched profile, used for the account badge. */
  readonly user = signal<User | null>(null);

  readonly themes: readonly ThemeOption[] = this.themeService.themes;
  readonly theme = this.themeService.theme;
  readonly backgroundEnabled = this.backgroundService.enabled;

  /** Contrast ratios are computed once from the preview palettes. */
  private readonly reports = new Map<ThemeId, ContrastReport>(
    THEMES.map((theme) => [
      theme.id,
      buildContrastReport(
        theme.palette.text,
        theme.palette.muted,
        theme.palette.primary,
        theme.palette.background,
      ),
    ]),
  );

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

  selectTheme(id: ThemeId): void {
    this.themeService.setTheme(id);
  }

  toggleBackground(): void {
    this.backgroundService.toggle();
  }

  report(theme: ThemeOption): ContrastReport {
    return (
      this.reports.get(theme.id) ??
      buildContrastReport(
        theme.palette.text,
        theme.palette.muted,
        theme.palette.primary,
        theme.palette.background,
      )
    );
  }

  contrastLabel(report: ContrastReport): string {
    if (report.passesAAA) {
      return 'AAA contrast';
    }
    if (report.passesAA) {
      return 'AA contrast';
    }
    return 'Low contrast';
  }

  formatRatio(ratio: number): string {
    return formatRatio(ratio);
  }
}
