export interface ContrastReport {
  text: number;
  muted: number;
  primary: number;
  lowest: number;
  passesAA: boolean;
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

export function relativeLuminance(hex: string): number {
  const [r, g, b] = parseHex(hex);
  return 0.2126 * linearChannel(r) + 0.7152 * linearChannel(g) + 0.0722 * linearChannel(b);
}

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
