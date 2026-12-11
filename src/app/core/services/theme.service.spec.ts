import { TestBed } from '@angular/core/testing';
import { describe, expect, it, beforeEach } from 'vitest';
import {
  DEFAULT_THEME,
  THEME_STORAGE_KEY,
  ThemeService,
} from './theme.service';

describe('ThemeService', () => {
  beforeEach(() => {
    localStorage.clear();
    document.documentElement.removeAttribute('data-theme');
    TestBed.resetTestingModule();
  });

  it('defaults to the violet theme and applies it to <html>', () => {
    const service = TestBed.inject(ThemeService);
    expect(service.theme()).toBe(DEFAULT_THEME);
    expect(document.documentElement.dataset['theme']).toBe(DEFAULT_THEME);
  });

  it('switches theme, updates the signal, and persists the choice', () => {
    const service = TestBed.inject(ThemeService);
    service.setTheme('terminal');

    expect(service.theme()).toBe('terminal');
    expect(document.documentElement.dataset['theme']).toBe('terminal');
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('terminal');
  });

  it('ignores an invalid stored value', () => {
    localStorage.setItem(THEME_STORAGE_KEY, 'not-a-theme');
    const service = TestBed.inject(ThemeService);
    expect(service.theme()).toBe(DEFAULT_THEME);
  });

  it('restores a valid stored value on construction', () => {
    localStorage.setItem(THEME_STORAGE_KEY, 'arctic');
    const service = TestBed.inject(ThemeService);
    expect(service.theme()).toBe('arctic');
    expect(document.documentElement.dataset['theme']).toBe('arctic');
  });
});
