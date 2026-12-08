import { Component, inject, signal, WritableSignal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router } from '@angular/router';
import { UserService } from '../../../core/services/user.service';

/**
 * User search page.
 * Find another user by exact username and open a conversation with them.
 *
 * All state is exposed as Angular Signals for reactive rendering.
 */
@Component({
  selector: 'app-user-search',
  standalone: true,
  imports: [ReactiveFormsModule],
  templateUrl: './user-search.html',
  styleUrl: './user-search.scss',
})
export class UserSearchPage {
  private readonly fb = inject(FormBuilder);
  private readonly userService = inject(UserService);
  private readonly router = inject(Router);

  protected readonly form = this.fb.group({
    username: ['', [Validators.required, Validators.minLength(3)]],
  });

  /** Reactive search results. */
  protected readonly results: WritableSignal<any[]> = signal<any[]>([]);
  /** Reactive loading state. */
  protected readonly loading: WritableSignal<boolean> = signal<boolean>(false);
  /** Reactive error message. */
  protected readonly error: WritableSignal<string> = signal<string>('');

  async search(): Promise<void> {
    const username = this.form.value.username?.trim();
    if (!username) {
      return;
    }
    this.loading.set(true);
    this.error.set('');
    this.results.set([]);
    try {
      const user = await this.userService.search(username);
      if (user) {
        this.results.set([user]);
      } else {
        this.error.set('No user found with that username.');
      }
    } catch (err: any) {
      this.error.set(err?.message || 'Search failed.');
      this.results.set([]);
    } finally {
      this.loading.set(false);
    }
  }

  openConversation(user: any): void {
    if (user?.id) {
      this.router.navigate(['/conversations', user.id]);
    }
  }

  statusClass(status: string): string {
    return 'badge ' + status;
  }
}
