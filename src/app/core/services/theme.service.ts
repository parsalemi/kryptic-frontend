import { Injectable, Signal, signal } from '@angular/core';

/** Theme identifiers are also the `data-theme` attribute values. */
export type ThemeId =
  | 'violet'
  | 'terminal'
  | 'arctic'
  | 'ember'
  | 'ocean'
  | 'sakura'
  | 'moss'
  | 'noir';

/** Colours needed to render a faithful miniature preview of a theme. */
export interface ThemePalette {
  background: string;
  surface: string;
  border: string;
  text: string;
  muted: string;
  primary: string;
  gradient: string;
}

export interface ThemeOption {
  id: ThemeId;
  name: string;
  description: string;
  palette: ThemePalette;
}

export const THEME_STORAGE_KEY = 'kryptic.theme';
export const DEFAULT_THEME: ThemeId = 'terminal';

/**
 * Metadata for the theme picker.
 *
 * The palettes themselves live in `src/scss/variables.scss`. This list only
 * duplicates the few colours needed for the static preview swatches (which
 * must show inactive themes as well) plus names and descriptions.
 */
export const THEMES: readonly ThemeOption[] = [
  {
    id: 'violet',
    name: 'Violet Cipher',
    description: 'Deep navy and violet glow — the original Kryptic cipher room.',
    palette: {
      background: '#0f172a',
      surface: '#1e293b',
      border: '#334155',
      text: '#f8fafc',
      muted: '#94a3b8',
      primary: '#818cf8',
      gradient: 'linear-gradient(90deg, #818cf8 0%, #c084fc 100%)',
    },
  },
  {
    id: 'terminal',
    name: 'Cipher Terminal',
    description: 'Black glass, phosphor green, and a faint scanline grid.',
    palette: {
      background: '#010604',
      surface: '#050d09',
      border: '#13402b',
      text: '#e8fff1',
      muted: '#5ad98d',
      primary: '#4ef08b',
      gradient: 'linear-gradient(90deg, #0b5c33 0%, #083f4a 100%)',
    },
  },
  {
    id: 'arctic',
    name: 'Arctic Ledger',
    description: 'Bright daylight ledger with crisp blue ink and strong contrast.',
    palette: {
      background: '#f3f7fb',
      surface: '#ffffff',
      border: '#d2e0eb',
      text: '#0d1f2f',
      muted: '#49657a',
      primary: '#2563eb',
      gradient: 'linear-gradient(90deg, #1d4ed8 0%, #0e7490 100%)',
    },
  },
  {
    id: 'ember',
    name: 'Ember Vault',
    description: 'Warm charcoal, copper light, and rose accents.',
    palette: {
      background: '#14100d',
      surface: '#1f1814',
      border: '#3d2f26',
      text: '#fdf6ec',
      muted: '#c7b3a3',
      primary: '#f59e0b',
      gradient: 'linear-gradient(90deg, #fbbf24 0%, #fb7185 100%)',
    },
  },
  {
    id: 'ocean',
    name: 'Abyssal Tide',
    description: 'Deep-sea teal with bioluminescent cyan light from below.',
    palette: {
      background: '#041217',
      surface: '#081b21',
      border: '#163d42',
      text: '#e6fffb',
      muted: '#6ad9d1',
      primary: '#22d3ee',
      gradient: 'linear-gradient(90deg, #67e8f9 0%, #5eead4 100%)',
    },
  },
  {
    id: 'sakura',
    name: 'Sakura Paper',
    description: 'Soft blush paper with plum ink and rose accents.',
    palette: {
      background: '#fff5f8',
      surface: '#ffffff',
      border: '#f0cfdb',
      text: '#3d1226',
      muted: '#8a4a64',
      primary: '#be185d',
      gradient: 'linear-gradient(90deg, #db2777 0%, #7c3aed 100%)',
    },
  },
  {
    id: 'moss',
    name: 'Moss & Parchment',
    description: 'Warm parchment and forest green for a calm, earthy room.',
    palette: {
      background: '#f6f1e2',
      surface: '#fffdf5',
      border: '#ddd8c2',
      text: '#1e2a18',
      muted: '#586b47',
      primary: '#2f6f3e',
      gradient: 'linear-gradient(90deg, #2f6f3e 0%, #c2410c 100%)',
    },
  },
  {
    id: 'noir',
    name: 'Obsidian Noir',
    description: 'Gallery-black monochrome with a sharp crimson accent.',
    palette: {
      background: '#09090b',
      surface: '#111113',
      border: '#27272a',
      text: '#fafafa',
      muted: '#a1a1aa',
      primary: '#fb7185',
      gradient: 'linear-gradient(90deg, #ffffff 0%, #fb7185 100%)',
    },
  },
];

function isThemeId(value: string | null): value is ThemeId {
  return THEMES.some((theme) => theme.id === value);
}

function readStoredTheme(): ThemeId {
  if (typeof localStorage === 'undefined') {
    return DEFAULT_THEME;
  }
  try {
    const stored = localStorage.getItem(THEME_STORAGE_KEY);
    return isThemeId(stored) ? stored : DEFAULT_THEME;
  } catch {
    return DEFAULT_THEME;
  }
}

/**
 * Applies the selected colour theme to `<html data-theme="...">`.
 *
 * The preference is persisted per browser. `index.html` contains a tiny inline
 * script that applies the stored theme before Angular boots, so there is no
 * flash of the default palette on reload.
 */
@Injectable({ providedIn: 'root' })
export class ThemeService {
  private readonly _theme = signal<ThemeId>(readStoredTheme());

  /** Currently active theme. */
  readonly theme: Signal<ThemeId> = this._theme.asReadonly();

  /** Available themes, in picker order. */
  readonly themes: readonly ThemeOption[] = THEMES;

  constructor() {
    this.apply(this._theme());
  }

  /** Switch theme and remember the choice in this browser. */
  setTheme(id: ThemeId): void {
    if (this._theme() === id) {
      return;
    }
    this._theme.set(id);
    try {
      localStorage.setItem(THEME_STORAGE_KEY, id);
    } catch {
      /* private browsing / storage disabled — the theme still applies */
    }
    this.apply(id);
  }

  private apply(id: ThemeId): void {
    if (typeof document === 'undefined') {
      return;
    }
    document.documentElement.setAttribute('data-theme', id);
  }
}
