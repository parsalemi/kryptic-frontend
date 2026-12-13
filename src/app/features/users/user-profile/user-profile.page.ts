import { Component, computed, DestroyRef, inject, signal, WritableSignal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { AuthService } from '../../../core/services/auth.service';
import { UserService } from '../../../core/services/user.service';
import { PublicUser, UserStatus } from '../../../core/models/user';
import { copyText } from '../../../core/utils/clipboard';
import { AvatarComponent } from '../../../shared/components/avatar/avatar.component';

/**
 * Read-only public profile for another account.
 *
 * The backend exposes only safe fields (username, avatar, presence, public key
 * and joined date); email addresses, private keys, TOTP secrets and session
 * metadata never reach this page.
 */
@Component({
  selector: 'app-user-profile',
  standalone: true,
  imports: [RouterLink, AvatarComponent],
  templateUrl: './user-profile.html',
  styleUrl: './user-profile.scss',
})
export class UserProfilePage {
  private readonly route = inject(ActivatedRoute);
  private readonly users = inject(UserService);
  private readonly auth = inject(AuthService);
  private readonly destroyRef = inject(DestroyRef);

  /** The profile being viewed, or null while loading / after an error. */
  protected readonly profile: WritableSignal<PublicUser | null> = signal<PublicUser | null>(null);
  /** Whether the profile request is in flight. */
  protected readonly loading: WritableSignal<boolean> = signal<boolean>(true);
  /** Load error message. */
  protected readonly error: WritableSignal<string> = signal<string>('');
  /** Whether the public key was copied successfully. */
  protected readonly copied: WritableSignal<boolean> = signal<boolean>(false);
  /** Copy error message. */
  protected readonly copyError: WritableSignal<string> = signal<string>('');

  /** True when this profile belongs to the signed-in account. */
  protected readonly isSelf = computed(() => {
    const me = this.auth.user();
    const profile = this.profile();
    return !!me && !!profile && me.id === profile.id;
  });

  /** Human-readable account creation date. */
  protected readonly joinedLabel = computed(() => {
    const joinedAt = this.profile()?.joinedAt;
    if (!joinedAt) {
      return '';
    }
    const date = new Date(joinedAt);
    if (Number.isNaN(date.getTime())) {
      return '';
    }
    return new Intl.DateTimeFormat(undefined, {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    }).format(date);
  });

  constructor() {
    this.route.paramMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((params) => {
      void this.load(params.get('userId'));
    });
  }

  protected async copyPublicKey(): Promise<void> {
    const publicKey = this.profile()?.publicKey;
    this.copied.set(false);
    this.copyError.set('');
    if (!publicKey) {
      this.copyError.set('This user has not published a public key.');
      return;
    }
    const copied = await copyText(publicKey);
    this.copied.set(copied);
    if (!copied) {
      this.copyError.set('Could not access the clipboard. Select the key and copy it manually.');
    }
  }

  protected statusClass(status: UserStatus): string {
    return 'badge ' + status;
  }

  private async load(userId: string | null): Promise<void> {
    this.copied.set(false);
    this.copyError.set('');
    this.profile.set(null);
    this.error.set('');
    this.loading.set(true);

    if (!userId) {
      this.error.set('No user selected.');
      this.loading.set(false);
      return;
    }

    try {
      const profile = await this.users.getById(userId);
      if (!profile) {
        this.error.set('This user could not be found.');
        return;
      }
      this.profile.set(profile);
    } catch (err: unknown) {
      this.error.set(this.messageOf(err, 'Could not load this profile.'));
    } finally {
      this.loading.set(false);
    }
  }

  private messageOf(error: unknown, fallback: string): string {
    if (error && typeof error === 'object') {
      const body = (error as { error?: unknown }).error;
      if (body && typeof body === 'object') {
        const message = (body as { message?: unknown }).message;
        if (typeof message === 'string' && message.trim()) {
          return message;
        }
      }
    }
    return fallback;
  }
}
