import { Component, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { NavbarComponent } from './shared/components/navbar/navbar.component';
import { BackgroundComponent } from './shared/components/background/background.component';
import { AuthService } from './core/services/auth.service';
import { BackgroundService } from './core/services/background.service';
import { SocketService } from './core/services/socket.service';
import { ThemeService } from './core/services/theme.service';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [RouterOutlet, NavbarComponent, BackgroundComponent],
  templateUrl: './app.html',
  styleUrl: './app.scss',
  host: {
    class: '[--navbar-h:57px] max-sm:[--navbar-h:49px]',
  },
})
export class App {
  private readonly auth = inject(AuthService);
  private readonly socket = inject(SocketService);
  protected readonly background = inject(BackgroundService);

  constructor() {
    inject(ThemeService);

    if (this.auth.isAuthenticated()) {
      void this.socket.connect(this.auth.accessToken);
    }
  }
}
