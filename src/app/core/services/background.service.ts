import { Injectable, Signal, signal } from '@angular/core';

export const BACKGROUND_STORAGE_KEY = 'kryptic.background';
export const DEFAULT_BACKGROUND = true;

export const BACKGROUND_ID_STORAGE_KEY = 'kryptic.background.id';

export type BackgroundId = 'cipher-rain' | 'aurora' | 'grid' | 'orbits';

export interface BackgroundOption {
  id: BackgroundId;
  name: string;
  description: string;
}

export const DEFAULT_BACKGROUND_ID: BackgroundId = 'cipher-rain';

export const BACKGROUNDS: readonly BackgroundOption[] = [
  {
    id: 'cipher-rain',
    name: 'Cipher Rain',
    description:
      'Drifting encrypted glyphs falling like digital rain. The original Kryptic backdrop.',
  },
  {
    id: 'aurora',
    name: 'Aurora Veil',
    description: 'Slow ribbons of theme colour breathing across a dark horizon.',
  },
  {
    id: 'grid',
    name: 'Pulse Grid',
    description: 'A faint coordinate grid with a sweeping light scan.',
  },
  {
    id: 'orbits',
    name: 'Cipher Orbits',
    description: 'Concentric rings and orbiting nodes circling the screen.',
  },
];

function isBackgroundId(value: string | null): value is BackgroundId {
  return BACKGROUNDS.some((background) => background.id === value);
}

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

function readStoredBackgroundId(): BackgroundId {
  if (typeof localStorage === 'undefined') {
    return DEFAULT_BACKGROUND_ID;
  }
  try {
    const stored = localStorage.getItem(BACKGROUND_ID_STORAGE_KEY);
    return isBackgroundId(stored) ? stored : DEFAULT_BACKGROUND_ID;
  } catch {
    return DEFAULT_BACKGROUND_ID;
  }
}

@Injectable({ providedIn: 'root' })
export class BackgroundService {
  private readonly _enabled = signal(readStoredBackground());
  private readonly _id = signal<BackgroundId>(readStoredBackgroundId());

  readonly enabled: Signal<boolean> = this._enabled.asReadonly();

  readonly id: Signal<BackgroundId> = this._id.asReadonly();

  readonly options: readonly BackgroundOption[] = BACKGROUNDS;

  setEnabled(enabled: boolean): void {
    if (this._enabled() === enabled) {
      return;
    }
    this._enabled.set(enabled);
    try {
      localStorage.setItem(BACKGROUND_STORAGE_KEY, enabled ? 'on' : 'off');
    } catch {
    }
  }

  toggle(): void {
    this.setEnabled(!this._enabled());
  }

  setBackground(id: BackgroundId): void {
    if (!isBackgroundId(id) || this._id() === id) {
      return;
    }
    this._id.set(id);
    try {
      localStorage.setItem(BACKGROUND_ID_STORAGE_KEY, id);
    } catch {
    }
  }
}
