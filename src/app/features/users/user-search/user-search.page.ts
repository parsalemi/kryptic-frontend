import { Component, inject } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router } from '@angular/router';
import { UserService } from '../../../core/services/user.service';

/**
 * User search page.
 * Find another user by exact username and open a conversation with them.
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

  protected results: any[] = [];
  protected loading = false;
  protected error = '';

  async search(): Promise<void> {
    const username = this.form.value.username?.trim();
    if (!username) {
      return;
    }
    this.loading = true;
    this.error = '';
    this.results = [];
    try {
      const data = await this.userService.search(username);
      const user = (data && data.user) ? data.user : null;
      this.results = user ? [user] : [];
      if (!user) {
        this.error = 'No user found with that username.';
      }
    } catch (err: any) {
      this.error = err?.message || 'Search failed.';
      this.results = [];
    } finally {
      this.loading = false;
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
