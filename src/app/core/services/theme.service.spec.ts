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

  it('defaults to the terminal theme and applies it to <html>', () => {
    const service = TestBed.inject(ThemeService);
    expect(DEFAULT_THEME).toBe('terminal');
    expect(service.theme()).toBe('terminal');
    expect(document.documentElement.dataset['theme']).toBe('terminal');
  });

  it('switches theme, updates the signal, and persists the choice', () => {
    const service = TestBed.inject(ThemeService);
    service.setTheme('arctic');

    expect(service.theme()).toBe('arctic');
    expect(document.documentElement.dataset['theme']).toBe('arctic');
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('arctic');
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
