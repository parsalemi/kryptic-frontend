import { Component, inject, signal, WritableSignal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import { UserService } from '../../../core/services/user.service';
import { LanguageService } from '../../../core/services/language.service';
import { PublicUser } from '../../../core/models/user';

/**
 * User search page.
 * Find another user by exact username and open a conversation with them.
 *
 * All state is exposed as Angular Signals for reactive rendering.
 */
@Component({
  selector: 'app-user-search',
  standalone: true,
  imports: [ReactiveFormsModule, RouterLink, TranslocoPipe],
  templateUrl: './user-search.html',
  styleUrl: './user-search.scss',
})
export class UserSearchPage {
  private readonly fb = inject(FormBuilder);
  private readonly userService = inject(UserService);
  private readonly router = inject(Router);
  private readonly language = inject(LanguageService);

  protected readonly form = this.fb.group({
    username: ['', [Validators.required, Validators.minLength(3)]],
  });

  /** Reactive search results. */
  protected readonly results: WritableSignal<PublicUser[]> = signal<PublicUser[]>([]);
  /** Reactive loading state. */
  protected readonly loading: WritableSignal<boolean> = signal<boolean>(false);
  /** Reactive error message. */
  protected readonly error: WritableSignal<string> = signal<string>('');
  /** Whether a search has been performed (to distinguish empty state). */
  protected readonly searched = signal<boolean>(false);

  async search(): Promise<void> {
    const username = this.form.value.username?.trim();
    if (!username) {
      return;
    }
    this.loading.set(true);
    this.error.set('');
    this.results.set([]);
    this.searched.set(false);
    try {
      const user = await this.userService.search(username);
      if (user) {
        this.results.set([user]);
      } else {
        this.error.set(this.language.translate('users.search.noUserFound'));
      }
    } catch (err: unknown) {
      this.error.set(this.language.errorMessage(err, 'errors.client.searchFailed'));
      this.results.set([]);
    } finally {
      this.loading.set(false);
      this.searched.set(true);
    }
  }

  openConversation(user: PublicUser): void {
    if (user.id) {
      void this.router.navigate(['/conversations', user.id]);
    }
  }

  statusClass(status: string): string {
    return `badge ${status}`;
  }
}
