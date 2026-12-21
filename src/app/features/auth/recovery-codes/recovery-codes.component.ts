import { Component, inject, input, OnDestroy, output, signal } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import { LanguageService } from '../../../core/services/language.service';
import { copyText } from '../../../core/utils/clipboard';

/**
 * One-time display of password-recovery codes.
 *
 * The plaintext exists only in this response, so the user is asked to save it
 * before continuing. Used both after enrolment and when regenerating codes from
 * the account page.
 */
@Component({
  selector: 'app-recovery-codes',
  standalone: true,
  imports: [TranslocoPipe],
  templateUrl: './recovery-codes.component.html',
  styleUrl: './recovery-codes.component.scss',
})
export class RecoveryCodesComponent implements OnDestroy {
  private readonly language = inject(LanguageService);

  readonly codes = input.required<string[]>();
  readonly username = input('');
  readonly title = input('');
  readonly intro = input('');
  /** Emitted when the user confirms the codes are saved. */
  readonly finished = output<void>();

  protected readonly copied = signal<boolean>(false);
  protected readonly copyError = signal<string>('');

  private copiedTimer: ReturnType<typeof setTimeout> | null = null;

  async copyAll(): Promise<void> {
    this.copyError.set('');
    const ok = await copyText(this.codes().join('\n'));
    if (!ok) {
      this.copyError.set(this.language.translate('auth.recoveryCodes.copyFailed'));
      return;
    }
    this.copied.set(true);
    if (this.copiedTimer) {
      clearTimeout(this.copiedTimer);
    }
    this.copiedTimer = setTimeout(() => this.copied.set(false), 2000);
  }

  download(): void {
    const fileTitle = this.language.translate('auth.recoveryCodes.fileTitle');
    const header = this.username()
      ? [
          fileTitle,
          this.language.translate('auth.recoveryCodes.fileAccount', {
            username: this.username(),
          }),
          '',
        ]
      : [fileTitle, ''];
    const text = [
      ...header,
      this.language.translate('auth.recoveryCodes.fileNote'),
      '',
      ...this.codes(),
      '',
    ].join('\n');

    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'kryptic-recovery-codes.txt';
    document.body.appendChild(link);
    link.click();
    link.remove();
    // Revoking immediately can cancel the download in some browsers.
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  done(): void {
    this.finished.emit();
  }

  ngOnDestroy(): void {
    if (this.copiedTimer) {
      clearTimeout(this.copiedTimer);
    }
  }
}
