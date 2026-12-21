import { Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import {
  BACKGROUNDS,
  BackgroundId,
  BackgroundOption,
  BackgroundService,
} from '../../../core/services/background.service';
import { LanguageService } from '../../../core/services/language.service';
import { THEMES, ThemeId, ThemeOption, ThemeService } from '../../../core/services/theme.service';
import { buildContrastReport, ContrastReport, formatRatio } from '../../../core/utils/contrast';
import { LocalNumberPipe } from '../../../core/pipes/local-number.pipe';

/**
 * Appearance preferences: colour theme, animated background style, and the
 * shared motion switch for every background. All choices persist locally in
 * this browser. Display names and descriptions come from the active locale,
 * while the theme/background ids stay the same across languages.
 */
@Component({
  selector: 'app-preferences',
  standalone: true,
  imports: [RouterLink, TranslocoPipe, LocalNumberPipe],
  templateUrl: './preferences.html',
  styleUrl: './preferences.scss',
})
export class PreferencesPage {
  private readonly themeService = inject(ThemeService);
  private readonly backgroundService = inject(BackgroundService);
  private readonly language = inject(LanguageService);

  readonly themes: readonly ThemeOption[] = this.themeService.themes;
  readonly theme = this.themeService.theme;
  readonly backgrounds: readonly BackgroundOption[] = this.backgroundService.options;
  readonly background = this.backgroundService.id;
  readonly backgroundEnabled = this.backgroundService.enabled;

  readonly activeBackground = computed(
    () => BACKGROUNDS.find((background) => background.id === this.background()) ?? BACKGROUNDS[0],
  );

  readonly activeBackgroundName = computed(() =>
    this.language.translate('backgrounds.' + this.activeBackground().id + '.name'),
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
      return this.language.translate('preferences.theme.contrastAAA');
    }
    if (report.passesAA) {
      return this.language.translate('preferences.theme.contrastAA');
    }
    return this.language.translate('preferences.theme.contrastLow');
  }

  formatRatio(ratio: number): string {
    return formatRatio(ratio);
  }
}
