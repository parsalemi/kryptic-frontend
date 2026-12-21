import { Component, inject } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import { AuthService } from '../../../core/services/auth.service';

/**
 * Shell for the admin area (`/admin`), guarded by `adminGuard`.
 *
 * The heavy sections are separate lazy-loaded routes so opening one of them
 * does not load the other views:
 *
 * - `/admin/overview` - counts and live backend health
 * - `/admin/users`    - account management, search and pagination
 * - `/admin/messages` - paginated encrypted message inspection
 */
@Component({
  selector: 'app-admin-layout',
  standalone: true,
  imports: [RouterOutlet, RouterLink, RouterLinkActive, TranslocoPipe],
  templateUrl: './admin-layout.page.html',
  styleUrl: './admin-layout.page.scss',
})
export class AdminLayoutPage {
  protected readonly auth = inject(AuthService);
}
