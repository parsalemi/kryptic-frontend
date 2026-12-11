/**
 * WCAG 2.1 contrast helpers.
 *
 * Used by the settings page to report the real contrast ratio of every theme
 * instead of trusting hand-written labels. Ratios follow the WCAG definition:
 *
 *   (L1 + 0.05) / (L2 + 0.05)
 *
 * Normal text needs at least 4.5:1 (AA) and 7:1 for AAA.
 */

export interface ContrastReport {
  /** Contrast of normal body text against the page background. */
  text: number;
  /** Contrast of muted/secondary text against the page background. */
  muted: number;
  /** Contrast of primary-coloured text against the page background. */
  primary: number;
  /** Lowest of the three ratios — the number reported in the UI. */
  lowest: number;
  /** AA for normal text requires 4.5:1. */
  passesAA: boolean;
  /** AAA for normal text requires 7:1. */
  passesAAA: boolean;
}

function parseHex(hex: string): [number, number, number] {
  let value = hex.trim().replace(/^#/, '');
  if (value.length === 3) {
    value = value
      .split('')
      .map((c) => c + c)
      .join('');
  }
  if (!/^[0-9a-f]{6}$/i.test(value)) {
    throw new Error(`Unsupported colour value: ${hex}`);
  }
  return [
    Number.parseInt(value.slice(0, 2), 16) / 255,
    Number.parseInt(value.slice(2, 4), 16) / 255,
    Number.parseInt(value.slice(4, 6), 16) / 255,
  ];
}

function linearChannel(channel: number): number {
  return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
}

/** Relative luminance (0 = black, 1 = white) of a `#rrggbb` colour. */
export function relativeLuminance(hex: string): number {
  const [r, g, b] = parseHex(hex);
  return 0.2126 * linearChannel(r) + 0.7152 * linearChannel(g) + 0.0722 * linearChannel(b);
}

/** Contrast ratio between two colours, from 1 (identical) to 21 (black/white). */
export function contrastRatio(foreground: string, background: string): number {
  const a = relativeLuminance(foreground);
  const b = relativeLuminance(background);
  const lighter = Math.max(a, b);
  const darker = Math.min(a, b);
  return (lighter + 0.05) / (darker + 0.05);
}

export function formatRatio(ratio: number): string {
  return `${ratio.toFixed(1)}:1`;
}

/** Build the contrast report shown on each theme card. */
export function buildContrastReport(
  text: string,
  muted: string,
  primary: string,
  background: string,
): ContrastReport {
  const textRatio = contrastRatio(text, background);
  const mutedRatio = contrastRatio(muted, background);
  const primaryRatio = contrastRatio(primary, background);
  const lowest = Math.min(textRatio, mutedRatio, primaryRatio);
  return {
    text: textRatio,
    muted: mutedRatio,
    primary: primaryRatio,
    lowest,
    passesAA: lowest >= 4.5,
    passesAAA: lowest >= 7,
  };
}
