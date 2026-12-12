import { ChangeDetectionStrategy, Component } from '@angular/core';

interface CipherGlyph {
  id: number;
  char: string;
  x: number;
  y: number;
  size: number;
  opacity: number;
  rotate: number;
  accent: boolean;
  large: boolean;
  blink: boolean;
  blinkDuration: number;
}

type CipherCharset = 'hex' | 'binary' | 'ascii';

interface CipherStream {
  id: number;
  left: number;
  top: number;
  text: string;
  size: number;
  opacity: number;
  duration: number;
  delay: number;
  accent: boolean;
}

const GLYPH_CHARS = '0123456789ABCDEFabcdef{}[]<>/\\|=+-*&^%$#@!?;:';
const HEX_CHARS = '0123456789ABCDEF';
const BINARY_CHARS = '01';
const ASCII_CHARS = '!"#$%&\'()*+,-./:;<=>?@[\\]^_`{|}~';

/** Mostly letters and digits, like the fragments floating in the reference. */
const BIG_GLYPH_CHARS = '0123456789ABCDEF';

function pick(chars: string): string {
  return chars[Math.floor(Math.random() * chars.length)] ?? '0';
}

function round(value: number, digits = 1): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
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

/**
 * Decorative cipher-rain layer for the Cipher Terminal theme.
 *
 * Renders low-contrast random streams and scattered glyphs behind the app
 * content. It is purely decorative: hidden from assistive technology, ignores
 * pointer input, and never reads or displays real message data.
 */
@Component({
  selector: 'app-cipher-rain',
  standalone: true,
  templateUrl: './cipher-rain.html',
  styleUrl: './cipher-rain.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CipherRainComponent {
  protected readonly glyphs = this.createGlyphs();
  protected readonly streams = this.createStreams();

  private createGlyphs(): CipherGlyph[] {
    const width = typeof window === 'undefined' ? 1200 : window.innerWidth;
    const count = Math.min(150, Math.max(60, Math.round(width / 11)));

    return Array.from({ length: count }, (_, id) => {
      const large = Math.random() < 0.07;
      const blink = Math.random() < 0.14;
      return {
        id,
        char: large && Math.random() < 0.7 ? pick(BIG_GLYPH_CHARS) : pick(GLYPH_CHARS),
        x: round(Math.random() * 100),
        y: round(Math.random() * 100),
        size: large ? round(1.3 + Math.random() * 0.8, 2) : round(0.5 + Math.random() * 0.8, 2),
        opacity: round(large ? 0.14 + Math.random() * 0.12 : 0.07 + Math.random() * 0.14, 2),
        rotate: round((Math.random() - 0.5) * 50),
        accent: Math.random() < 0.18,
        large,
        blink,
        blinkDuration: round(3.5 + Math.random() * 5.5, 1),
      };
    });
  }

  private createStreams(): CipherStream[] {
    const width = typeof window === 'undefined' ? 1200 : window.innerWidth;
    const count = Math.min(34, Math.max(14, Math.round(width / 42)));
    const step = 100 / count;

    return Array.from({ length: count }, (_, id) => {
      const length = 70 + Math.floor(Math.random() * 70);
      const charset = charsetFor(pickCharset());
      const text = Array.from({ length }, () => pick(charset)).join('');

      return {
        id,
        left: round((id + 0.5) * step + (Math.random() - 0.5) * 3.5),
        top: round(-24 + Math.random() * 8),
        text,
        size: round(0.6 + Math.random() * 0.22, 2),
        opacity: round(0.1 + Math.random() * 0.12, 2),
        duration: round(22 + Math.random() * 30),
        delay: round(Math.random() * -55),
        accent: Math.random() < 0.22,
      };
    });
  }
}
