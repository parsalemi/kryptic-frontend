import { Component, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { NavbarComponent } from './shared/components/navbar/navbar.component';
import { CipherRainComponent } from './shared/components/cipher-rain/cipher-rain.component';
import { AuthService } from './core/services/auth.service';
import { BackgroundService } from './core/services/background.service';
import { SocketService } from './core/services/socket.service';
import { ThemeService } from './core/services/theme.service';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [RouterOutlet, NavbarComponent, CipherRainComponent],
  templateUrl: './app.html',
  styleUrl: './app.scss',
  // Responsive navbar height, inherited by every layout that subtracts it.
  host: {
    class:
      '[--navbar-h:57px] max-[620px]:[--navbar-h:49px] max-[360px]:[--navbar-h:47px]',
  },
})
export class App {
  private readonly auth = inject(AuthService);
  private readonly socket = inject(SocketService);
  protected readonly background = inject(BackgroundService);

  constructor() {
    // Instantiate the theme service at boot so the saved palette is applied
    // before the first route renders.
    inject(ThemeService);

    // Restore presence after a page reload: the access token survives in
    // storage, so reconnect the chat socket even if the user never opens a
    // conversation page.
    if (this.auth.isAuthenticated()) {
      void this.socket.connect(this.auth.accessToken);
    }
  }
}
