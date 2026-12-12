import { Component, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { NavbarComponent } from './shared/components/navbar/navbar.component';
import { CipherRainComponent } from './shared/components/cipher-rain/cipher-rain.component';
import { AuthService } from './core/services/auth.service';
import { SocketService } from './core/services/socket.service';
import { ThemeService } from './core/services/theme.service';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [RouterOutlet, NavbarComponent, CipherRainComponent],
  templateUrl: './app.html',
  styleUrl: './app.scss',
})
export class App {
  private readonly auth = inject(AuthService);
  private readonly socket = inject(SocketService);
  private readonly themeService = inject(ThemeService);

  /** Current palette; the cipher layer is terminal-only. */
  protected readonly theme = this.themeService.theme;

  constructor() {
    // Restore presence after a page reload: the access token survives in
    // storage, so reconnect the chat socket even if the user never opens a
    // conversation page.
    if (this.auth.isAuthenticated()) {
      void this.socket.connect(this.auth.accessToken);
    }
  }
}
