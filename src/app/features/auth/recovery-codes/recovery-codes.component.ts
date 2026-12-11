import { Component, input, OnDestroy, output, signal } from '@angular/core';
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
  templateUrl: './recovery-codes.component.html',
  styleUrl: './recovery-codes.component.scss',
})
export class RecoveryCodesComponent implements OnDestroy {
  readonly codes = input.required<string[]>();
  readonly username = input('');
  readonly title = input('Save your recovery codes');
  readonly intro = input(
    'Each code can be used once to set a new password if you ever forget it. ' +
      'Store them somewhere safe and offline.',
  );
  /** Emitted when the user confirms the codes are saved. */
  readonly finished = output<void>();

  protected readonly copied = signal<boolean>(false);
  protected readonly copyError = signal<string>('');

  private copiedTimer: ReturnType<typeof setTimeout> | null = null;

  async copyAll(): Promise<void> {
    this.copyError.set('');
    const ok = await copyText(this.codes().join('\n'));
    if (!ok) {
      this.copyError.set('Could not copy automatically. Select the codes and copy them manually.');
      return;
    }
    this.copied.set(true);
    if (this.copiedTimer) {
      clearTimeout(this.copiedTimer);
    }
    this.copiedTimer = setTimeout(() => this.copied.set(false), 2000);
  }

  download(): void {
    const header = this.username()
      ? ['Kryptic recovery codes', `Account: ${this.username()}`, '']
      : ['Kryptic recovery codes', ''];
    const text = [
      ...header,
      'Each code can be used once to reset your password.',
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
