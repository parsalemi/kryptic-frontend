import { Component, DestroyRef, computed, effect, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router, RouterLink, RouterLinkActive } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import { ResendRequestDto } from '../../../core/models/message';
import { AuthService } from '../../../core/services/auth.service';
import { LanguageService } from '../../../core/services/language.service';
import { MessageService } from '../../../core/services/message.service';
import { SocketService } from '../../../core/services/socket.service';
import { LocalNumberPipe } from '../../../core/pipes/local-number.pipe';
import { AvatarComponent } from '../avatar/avatar.component';

@Component({
  selector: 'app-navbar',
  standalone: true,
  imports: [RouterLink, RouterLinkActive, AvatarComponent, TranslocoPipe, LocalNumberPipe],
  templateUrl: './navbar.html',
  styleUrl: './navbar.scss',
})
export class NavbarComponent {
  readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly language = inject(LanguageService);
  private readonly messageService = inject(MessageService);
  private readonly socket = inject(SocketService);
  private readonly destroyRef = inject(DestroyRef);

  /** Pending resend requests waiting for this user as the sender. */
  private readonly pendingResend = signal<ResendRequestDto[]>([]);
  readonly pendingResendCount = computed(() => this.pendingResend().length);
  private syncToken = 0;
  private eventEpoch = 0;

  /** Accessible name for the avatar link, which hides its text on phones. */
  readonly accountLabel = computed(() => {
    const username = this.auth.user()?.username;
    return username
      ? this.language.translate('nav.accountLabelNamed', { username })
      : this.language.translate('nav.accountLabel');
  });

  /** Accessible name for Conversations, including any waiting requests. */
  readonly conversationsLabel = computed(() => {
    const count = this.pendingResendCount();
    if (count === 0) {
      return this.language.translate('nav.conversationsLabel');
    }
    return this.language.translate('nav.conversationsWithRequests', {
      count: this.language.formatNumber(count),
    });
  });

  constructor() {
    // The navbar shows the account avatar on every page. Login already fills
    // the signal, but after a reload it is empty until a page asks for it.
    if (this.auth.isAuthenticated() && !this.auth.user()) {
      void this.auth.me().catch(() => {
        /* keep the generic account icon when the profile cannot be loaded */
      });
    }

    this.socket.resendRequested
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((request) => this.handleResendRequested(request));
    this.socket.resendRequestResolved
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((request) => this.handleResendResolved(request));

    // Fetch pending requests whenever a user session appears (login or reload)
    // and clear them on logout.
    effect(() => {
      const user = this.auth.user();
      if (!this.auth.isAuthenticated() || !user) {
        this.syncToken++;
        this.pendingResend.set([]);
        return;
      }
      void this.syncPendingResendRequests();
    });
  }

  private handleResendRequested(request: ResendRequestDto): void {
    if (request.sender_id !== this.auth.user()?.id) {
      return;
    }
    this.eventEpoch++;
    this.pendingResend.update((requests) => {
      const rest = requests.filter(
        (item) => item.id !== request.id && item.message_id !== request.message_id,
      );
      return request.status === 'pending' ? [...rest, request] : rest;
    });
  }

  private handleResendResolved(request: ResendRequestDto): void {
    if (request.sender_id !== this.auth.user()?.id) {
      return;
    }
    this.eventEpoch++;
    this.pendingResend.update((requests) =>
      requests.filter((item) => item.id !== request.id),
    );
  }

  private async syncPendingResendRequests(): Promise<void> {
    const userId = this.auth.user()?.id;
    if (!userId) {
      return;
    }
    const token = ++this.syncToken;
    const epoch = this.eventEpoch;
    try {
      const requests = await this.messageService.getPendingResendRequests();
      if (token !== this.syncToken || userId !== this.auth.user()?.id) {
        return;
      }
      if (epoch !== this.eventEpoch) {
        // A live event landed while loading; fetch once more so the badge is
        // not overwritten by a stale list.
        void this.syncPendingResendRequests();
        return;
      }
      this.pendingResend.set(
        requests.filter(
          (request) => request.status === 'pending' && request.sender_id === userId,
        ),
      );
    } catch {
      /* Non-fatal: the inbox pages load pending requests themselves. */
    }
  }

  async logout(): Promise<void> {
    await this.auth.logout().catch(() => {
      /* best-effort */
    });
    await this.router.navigateByUrl('/login');
  }
}
