import { Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import {
  REPOSITORY_DISPLAY_URL,
  REPOSITORY_URL,
} from '../../core/config/project-links';
import { AuthService } from '../../core/services/auth.service';

@Component({
  selector: 'app-about',
  standalone: true,
  imports: [RouterLink, TranslocoPipe],
  templateUrl: './about.page.html',
  styleUrl: './about.page.scss',
})
export class AboutPage {
  readonly auth = inject(AuthService);

  protected readonly repositoryUrl = REPOSITORY_URL;
  protected readonly repositoryDisplayUrl = REPOSITORY_DISPLAY_URL;
}
