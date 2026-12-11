import { describe, expect, it } from 'vitest';
import {
  buildContrastReport,
  contrastRatio,
  formatRatio,
  relativeLuminance,
} from './contrast';
import { THEMES } from '../services/theme.service';

describe('contrast utilities', () => {
  it('computes the black/white extreme as 21:1', () => {
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 5);
  });

  it('computes identical colours as 1:1', () => {
    expect(contrastRatio('#818cf8', '#818cf8')).toBeCloseTo(1, 5);
  });

  it('expands three-digit hex colours', () => {
    expect(relativeLuminance('#fff')).toBeCloseTo(1, 5);
    expect(relativeLuminance('#000')).toBeCloseTo(0, 5);
  });

  it('rejects malformed colours instead of returning a wrong ratio', () => {
    expect(() => relativeLuminance('not-a-colour')).toThrow();
  });

  it('formats ratios to one decimal place', () => {
    expect(formatRatio(7.04)).toBe('7.0:1');
  });

  it('reports every built-in theme as WCAG AA or better', () => {
    for (const theme of THEMES) {
      const report = buildContrastReport(
        theme.palette.text,
        theme.palette.muted,
        theme.palette.primary,
        theme.palette.background,
      );
      expect(report.passesAA, `${theme.name} should pass AA`).toBe(true);
      expect(report.lowest).toBeGreaterThanOrEqual(4.5);
    }
  });
});
