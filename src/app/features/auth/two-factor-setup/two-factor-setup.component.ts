import {
  Component,
  computed,
  inject,
  input,
  OnDestroy,
  output,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TranslocoPipe } from '@jsverse/transloco';
import { LanguageService } from '../../../core/services/language.service';
import { TwoFactorSetup } from '../../../core/models/user';
import { copyText } from '../../../core/utils/clipboard';

/**
 * Authenticator enrolment panel.
 *
 * Shows a QR code for scanning plus the Base32 secret for manual entry, so a
 * user whose authenticator app is on the same device can type it in instead of
 * scanning. Emits the 6-digit code the parent should verify.
 */
@Component({
  selector: 'app-two-factor-setup',
  standalone: true,
  imports: [FormsModule, TranslocoPipe],
  templateUrl: './two-factor-setup.component.html',
  styleUrl: './two-factor-setup.component.scss',
})
export class TwoFactorSetupComponent implements OnDestroy {
  private readonly language = inject(LanguageService);

  readonly setup = input.required<TwoFactorSetup>();
  readonly username = input.required<string>();
  readonly busy = input(false);
  readonly error = input('');

  /** Emits a complete 6-digit code. */
  readonly confirmed = output<string>();

  protected readonly code = signal('');
  protected readonly copied = signal(false);
  protected readonly copyError = signal('');
  protected readonly accountLabel = computed(() => `Kryptic:${this.username()}`);

  private copiedTimer: ReturnType<typeof setTimeout> | null = null;

  onCodeChange(value: string): void {
    this.code.set(value.replace(/\D/g, '').slice(0, 6));
  }

  submit(): void {
    const code = this.code();
    if (code.length === 6 && !this.busy()) {
      this.confirmed.emit(code);
    }
  }

  async copySecret(): Promise<void> {
    this.copyError.set('');
    const ok = await copyText(this.setup().secret);
    if (!ok) {
      this.copyError.set(this.language.translate('auth.twoFactor.copyFailed'));
      return;
    }
    this.copied.set(true);
    if (this.copiedTimer) {
      clearTimeout(this.copiedTimer);
    }
    this.copiedTimer = setTimeout(() => this.copied.set(false), 2000);
  }

  ngOnDestroy(): void {
    if (this.copiedTimer) {
      clearTimeout(this.copiedTimer);
    }
  }
}
