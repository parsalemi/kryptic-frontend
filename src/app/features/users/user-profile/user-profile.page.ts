import { Component, inject, OnInit } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { UserService } from '../../../core/services/user.service';

/**
 * User profile page.
 * Displays a user's public profile and offers to start a conversation.
 */
@Component({
  selector: 'app-user-profile',
  standalone: true,
  imports: [],
  templateUrl: './user-profile.html',
  styleUrl: './user-profile.scss',
})
export class UserProfilePage implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly userService = inject(UserService);
  private readonly router = inject(Router);

  protected user: any = null;
  protected loading = true;
  protected error = '';

  ngOnInit(): void {
    const userId = this.route.snapshot.paramMap.get('userId');
    if (userId) {
      this.load(userId);
    } else {
      this.error = 'No user specified.';
      this.loading = false;
    }
  }

  async load(userId: string): Promise<void> {
    this.loading = true;
    this.error = '';
    try {
      this.user = await this.userService.getById(userId);
    } catch (err: any) {
      this.error = err?.message || 'Unable to load profile.';
    } finally {
      this.loading = false;
    }
  }

  startConversation(): void {
    if (this.user?.id) {
      this.router.navigate(['/conversations', this.user.id]);
    }
  }

  goBack(): void {
    this.router.navigate(['/conversations']);
  }

  statusClass(status: string): string {
    return 'badge ' + status;
  }
}
