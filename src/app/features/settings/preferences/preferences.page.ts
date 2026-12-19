import { Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import {
  BACKGROUNDS,
  BackgroundId,
  BackgroundOption,
  BackgroundService,
} from '../../../core/services/background.service';
import { THEMES, ThemeId, ThemeOption, ThemeService } from '../../../core/services/theme.service';
import { buildContrastReport, ContrastReport, formatRatio } from '../../../core/utils/contrast';

/**
 * Appearance preferences: colour theme, animated background style, and the
 * shared motion switch for every background. All choices persist locally in
 * this browser.
 */
@Component({
  selector: 'app-preferences',
  standalone: true,
  imports: [RouterLink],
  templateUrl: './preferences.html',
  styleUrl: './preferences.scss',
})
export class PreferencesPage {
  private readonly themeService = inject(ThemeService);
  private readonly backgroundService = inject(BackgroundService);

  readonly themes: readonly ThemeOption[] = this.themeService.themes;
  readonly theme = this.themeService.theme;
  readonly backgrounds: readonly BackgroundOption[] = this.backgroundService.options;
  readonly background = this.backgroundService.id;
  readonly backgroundEnabled = this.backgroundService.enabled;

  readonly activeBackground = computed(
    () => BACKGROUNDS.find((background) => background.id === this.background()) ?? BACKGROUNDS[0],
  );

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

  selectTheme(id: ThemeId): void {
    this.themeService.setTheme(id);
  }

  selectBackground(id: BackgroundId): void {
    this.backgroundService.setBackground(id);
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
