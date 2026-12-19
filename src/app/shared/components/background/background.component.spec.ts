import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import type { BackgroundId } from '../../../core/services/background.service';
import { BackgroundComponent } from './background.component';

describe('BackgroundComponent', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [BackgroundComponent] });
  });

  function create(variant: BackgroundId) {
    const fixture = TestBed.createComponent(BackgroundComponent);
    fixture.componentRef.setInput('variant', variant);
    fixture.detectChanges();
    return fixture;
  }

  it.each([
    ['cipher-rain', ['cipher-layer primary', 'cipher-layer accent']],
    ['aurora', ['aurora-layer one', 'aurora-layer two', 'aurora-layer three']],
    ['grid', ['grid-field', 'grid-scan']],
    [
      'orbits',
      ['orbit-ring one', 'orbit-ring two', 'orbit-sweep', 'orbit-arm one', 'orbit-arm two'],
    ],
  ] as const)('renders the %s layers', (variant, expected) => {
    const fixture = create(variant);
    const element = fixture.nativeElement as HTMLElement;
    const scene = element.querySelector('.background-scene');

    expect(scene?.getAttribute('data-variant')).toBe(variant);
    expect(Array.from(scene?.children ?? []).map((child) => child.className)).toEqual([
      ...expected,
    ]);
  });

  it('builds the SVG masks only for the cipher-rain backdrop', () => {
    const cipher = create('cipher-rain');
    const cipherElement = cipher.nativeElement as HTMLElement;
    expect(cipherElement.style.getPropertyValue('--cipher-mask-primary')).toContain(
      'data:image/svg+xml',
    );
    expect(cipherElement.style.getPropertyValue('--cipher-mask-accent')).toContain(
      'data:image/svg+xml',
    );

    const aurora = create('aurora');
    const auroraElement = aurora.nativeElement as HTMLElement;
    expect(auroraElement.style.getPropertyValue('--cipher-mask-primary')).toBe('');
    expect(auroraElement.style.getPropertyValue('--cipher-mask-accent')).toBe('');
  });

  it('marks the host as aria-hidden decorative content', () => {
    const fixture = create('orbits');
    const scene = (fixture.nativeElement as HTMLElement).querySelector('.background-scene');
    expect(scene?.getAttribute('aria-hidden')).toBe('true');
  });
});
