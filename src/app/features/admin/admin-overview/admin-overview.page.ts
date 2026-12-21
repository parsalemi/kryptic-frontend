import { Component, OnDestroy, OnInit, inject, signal } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import {
  AdminService,
  AdminStats,
  AdminSystemStatus,
} from '../../../core/services/admin.service';
import { LocalNumberPipe } from '../../../core/pipes/local-number.pipe';
import { LanguageService } from '../../../core/services/language.service';
import {
  formatBytes,
  formatDate,
  formatPercent,
  formatUptime,
} from '../admin-format';

/**
 * `/admin/overview` - account/message counts plus live backend health.
 *
 * Only this view polls: it refreshes the counters and system status every 10
 * seconds, so the users and messages pages never fetch in the background.
 */
@Component({
  selector: 'app-admin-overview',
  standalone: true,
  imports: [TranslocoPipe, LocalNumberPipe],
  templateUrl: './admin-overview.page.html',
  styleUrl: './admin-overview.page.scss',
})
export class AdminOverviewPage implements OnInit, OnDestroy {
  private readonly admin = inject(AdminService);
  private readonly language = inject(LanguageService);

  protected readonly stats = signal<AdminStats | null>(null);
  protected readonly statsError = signal('');

  protected readonly system = signal<AdminSystemStatus | null>(null);
  protected readonly systemError = signal('');

  protected readonly loading = signal(true);
  protected readonly refreshing = signal(false);

  private refreshTimer: ReturnType<typeof setInterval> | null = null;

  ngOnInit(): void {
    void this.loadAll();
    this.refreshTimer = setInterval(() => {
      void this.refreshLive();
    }, 10000);
  }

  ngOnDestroy(): void {
    if (this.refreshTimer) {
      clearInterval(this.refreshTimer);
      this.refreshTimer = null;
    }
  }

  protected readonly formatBytes = formatBytes;
  protected readonly formatPercent = formatPercent;
  protected readonly formatUptime = formatUptime;
  protected readonly formatDate = formatDate;

  private async loadAll(): Promise<void> {
    this.loading.set(true);
    await Promise.allSettled([this.loadStats(), this.loadSystem()]);
    this.loading.set(false);
  }

  protected async refreshAll(): Promise<void> {
    this.refreshing.set(true);
    await Promise.allSettled([this.loadStats(), this.loadSystem()]);
    this.refreshing.set(false);
  }

  private async refreshLive(): Promise<void> {
    await Promise.allSettled([this.loadStats(), this.loadSystem()]);
  }

  private async loadStats(): Promise<void> {
    try {
      this.stats.set(await this.admin.getStats());
      this.statsError.set('');
    } catch (error: unknown) {
      this.statsError.set(this.language.errorMessage(error, 'errors.client.statsLoadFailed'));
    }
  }

  private async loadSystem(): Promise<void> {
    try {
      this.system.set(await this.admin.getSystemStatus());
      this.systemError.set('');
    } catch (error: unknown) {
      this.systemError.set(
        this.language.errorMessage(error, 'errors.client.systemStatusLoadFailed'),
      );
    }
  }
}
