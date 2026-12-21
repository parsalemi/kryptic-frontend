import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { AvatarId, avatarSrc } from '../../../core/models/avatar';
import { LanguageService } from '../../../core/services/language.service';

/**
 * Renders a user's chosen avatar, falling back to a coloured initial when the
 * account has no avatar id (or stored data predates the avatar feature).
 *
 * Decorative by default: it sits next to a visible name, so screen readers skip
 * it. Pass `[decorative]="false"` when the avatar is the only label.
 */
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
  /** Rendered width and height in pixels. */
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
