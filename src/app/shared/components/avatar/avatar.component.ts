import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { AvatarId, avatarSrc } from '../../../core/models/avatar';
import { LanguageService } from '../../../core/services/language.service';

@Component({
  selector: 'app-avatar',
  standalone: true,
  templateUrl: './avatar.html',
  styleUrl: './avatar.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AvatarComponent {
  private readonly language = inject(LanguageService);
  readonly username = input<string>('');
  readonly avatarId = input<AvatarId | undefined>(undefined);
  readonly size = input<number>(40);
  readonly decorative = input<boolean>(true);

  protected readonly src = computed(() => avatarSrc(this.avatarId()));
  protected readonly initial = computed(() => {
    const name = this.username().trim();
    return name ? name[0].toUpperCase() : '?';
  });
  protected readonly altText = computed(() => {
    if (this.decorative()) {
      return '';
    }
    const name = this.username().trim();
    return name
      ? this.language.translate('avatars.altNamed', { name })
      : this.language.translate('avatars.altDefault');
  });
  protected readonly fallbackBackground = computed(() => {
    const name = this.username() || '?';
    let hash = 7;
    for (const character of name) {
      hash = (hash * 31 + character.charCodeAt(0)) >>> 0;
    }
    const hue = hash % 360;
    return `linear-gradient(135deg, hsl(${hue} 62% 44%), hsl(${(hue + 52) % 360} 68% 28%))`;
  });
}
