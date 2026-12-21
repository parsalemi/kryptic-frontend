import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import { LANGUAGES, LanguageOption } from '../../../core/i18n/languages';
import { LanguageService } from '../../../core/services/language.service';

@Component({
  selector: 'app-language-switcher',
  standalone: true,
  imports: [TranslocoPipe],
  templateUrl: './language-switcher.html',
  styleUrl: './language-switcher.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LanguageSwitcherComponent {
  private readonly languageService = inject(LanguageService);

  protected readonly target = computed<LanguageOption>(() => {
    const current = this.languageService.language();
    return LANGUAGES.find((option) => option.id !== current) ?? LANGUAGES[0];
  });

  protected switchLanguage(): void {
    void this.languageService.setLanguage(this.target().id);
  }
}
