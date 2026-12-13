import { Injectable, Signal, signal } from '@angular/core';

export const BACKGROUND_STORAGE_KEY = 'kryptic.background';
export const DEFAULT_BACKGROUND = true;

function readStoredBackground(): boolean {
  if (typeof localStorage === 'undefined') {
    return DEFAULT_BACKGROUND;
  }
  try {
    return localStorage.getItem(BACKGROUND_STORAGE_KEY) !== 'off';
  } catch {
    return DEFAULT_BACKGROUND;
  }
}

/**
 * Per-browser preference for the decorative cipher-rain layer.
 *
 * The layer is expensive to keep animating, so it can be switched off without
 * touching the theme or any other animation. Like the theme, the choice lives
 * in localStorage and is read synchronously before the first render.
 */
@Injectable({ providedIn: 'root' })
export class BackgroundService {
  private readonly _enabled = signal(readStoredBackground());

  /** Whether the animated cipher background is allowed to render. */
  readonly enabled: Signal<boolean> = this._enabled.asReadonly();

  setEnabled(enabled: boolean): void {
    if (this._enabled() === enabled) {
      return;
    }
    this._enabled.set(enabled);
    try {
      localStorage.setItem(BACKGROUND_STORAGE_KEY, enabled ? 'on' : 'off');
    } catch {
      /* private browsing / storage disabled — the choice still applies */
    }
  }

  toggle(): void {
    this.setEnabled(!this._enabled());
  }
}
