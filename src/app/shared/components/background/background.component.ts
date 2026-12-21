import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  effect,
  inject,
  input,
} from '@angular/core';
import type { BackgroundId } from '../../../core/services/background.service';

const HEX_CHARS = '0123456789ABCDEF';
const BINARY_CHARS = '01';
const ASCII_CHARS = '!"#$%&\'()*+,-./:;<=>?@[\\]^_`{|}~';
const GLYPH_CHARS = '0123456789ABCDEFabcdef{}[]<>/\\|=+-*&^%$#@!?;:';
const BIG_GLYPH_CHARS = '0123456789ABCDEF';

interface TileOptions {
  width: number;
  height: number;
  columns: number;
  lineHeight: number;
  fontSize: number;
  glyphCount: number;
}

interface CipherTile {
  mask: string;
  width: number;
  height: number;
}

type CipherCharset = 'hex' | 'binary' | 'ascii';

interface NavigatorWithMemory extends Navigator {
  readonly deviceMemory?: number;
}

function isLowPowerDevice(): boolean {
  if (typeof navigator === 'undefined') {
    return false;
  }

  const memoryInGb = (navigator as NavigatorWithMemory).deviceMemory;
  const lowMemory = typeof memoryInGb === 'number' && memoryInGb <= 4;
  const fewCores = navigator.hardwareConcurrency > 0 && navigator.hardwareConcurrency <= 4;
  return lowMemory || fewCores;
}

function pick(chars: string): string {
  return chars[Math.floor(Math.random() * chars.length)] ?? '0';
}

function round(value: number, digits = 1): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function xmlChar(char: string): string {
  return char.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function pickCharset(): CipherCharset {
  const roll = Math.random();
  if (roll < 0.4) {
    return 'binary';
  }
  return roll < 0.82 ? 'hex' : 'ascii';
}

function charsetFor(charset: CipherCharset): string {
  switch (charset) {
    case 'binary':
      return BINARY_CHARS;
    case 'ascii':
      return ASCII_CHARS;
    default:
      return HEX_CHARS;
  }
}

function buildTile(options: TileOptions): CipherTile {
  const { width, height, columns, lineHeight, fontSize, glyphCount } = options;
  const columnWidth = width / columns;
  const rows = Math.ceil(height / lineHeight);
  const parts: string[] = [];

  for (let column = 0; column < columns; column++) {
    const x = round((column + 0.5) * columnWidth + (Math.random() - 0.5) * columnWidth * 0.2);
    const chars = charsetFor(pickCharset());

    for (let row = 0; row < rows; row++) {
      const y = round((row + 1) * lineHeight - lineHeight * 0.22);
      const opacity = round(
        Math.random() < 0.08 ? 0.7 + Math.random() * 0.2 : 0.14 + Math.random() * 0.45,
        2,
      );
      parts.push(
        `<text x="${x}" y="${y}" fill-opacity="${opacity}">${xmlChar(pick(chars))}</text>`,
      );
    }
  }

  for (let glyph = 0; glyph < glyphCount; glyph++) {
    const large = Math.random() < 0.09;
    const size = large ? round(16 + Math.random() * 12) : round(6 + Math.random() * 9);
    const x = round(Math.random() * width);
    const y = round(size + Math.random() * (height - size));
    const opacity = round(large ? 0.25 + Math.random() * 0.35 : 0.12 + Math.random() * 0.35, 2);
    const rotate = round((Math.random() - 0.5) * 40);
    const char = xmlChar(large ? pick(BIG_GLYPH_CHARS) : pick(GLYPH_CHARS));

    parts.push(
      `<text x="${x}" y="${y}" font-size="${size}" fill-opacity="${opacity}"` +
        ` transform="rotate(${rotate} ${x} ${y})">${char}</text>`,
    );
  }

  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"` +
    ` viewBox="0 0 ${width} ${height}">` +
    `<g font-family="ui-monospace, SFMono-Regular, Menlo, Consolas, monospace"` +
    ` font-size="${fontSize}" fill="#fff" text-anchor="middle">` +
    parts.join('') +
    '</g></svg>';

  return {
    mask: `url("data:image/svg+xml,${encodeURIComponent(svg)}")`,
    width,
    height,
  };
}

@Component({
  selector: 'app-background',
  standalone: true,
  templateUrl: './background.html',
  styleUrl: './background.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BackgroundComponent {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly destroyRef = inject(DestroyRef);

  readonly variant = input.required<BackgroundId>();

  private tilesReady = false;

  constructor() {
    effect(() => {
      if (this.variant() === 'cipher-rain') {
        this.ensureCipherTiles();
      }
    });

    const element = this.host.nativeElement;

    if (isLowPowerDevice()) {
      element.classList.add('background-low-power');
    }

    const syncVisibility = (): void => {
      element.classList.toggle('background-paused', document.hidden);
    };
    syncVisibility();
    document.addEventListener('visibilitychange', syncVisibility);
    this.destroyRef.onDestroy(() => {
      document.removeEventListener('visibilitychange', syncVisibility);
    });
  }

  private ensureCipherTiles(): void {
    if (this.tilesReady) {
      return;
    }
    this.tilesReady = true;

    const primary = buildTile({
      width: 960,
      height: 360,
      columns: 34,
      lineHeight: 14,
      fontSize: 11,
      glyphCount: 44,
    });
    const accent = buildTile({
      width: 760,
      height: 400,
      columns: 12,
      lineHeight: 13,
      fontSize: 10,
      glyphCount: 20,
    });

    const style = this.host.nativeElement.style;
    style.setProperty('--cipher-mask-primary', primary.mask);
    style.setProperty('--cipher-tile-primary', `${primary.width}px ${primary.height}px`);
    style.setProperty('--cipher-shift-primary', `${primary.height}px`);
    style.setProperty('--cipher-mask-accent', accent.mask);
    style.setProperty('--cipher-tile-accent', `${accent.width}px ${accent.height}px`);
    style.setProperty('--cipher-shift-accent', `${accent.height}px`);
  }
}
