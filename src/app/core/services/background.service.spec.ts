import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  BACKGROUND_STORAGE_KEY,
  BackgroundService,
  DEFAULT_BACKGROUND,
} from './background.service';

describe('BackgroundService', () => {
  beforeEach(() => {
    localStorage.clear();
    TestBed.resetTestingModule();
  });

  it('defaults to an enabled background', () => {
    const service = TestBed.inject(BackgroundService);
    expect(service.enabled()).toBe(DEFAULT_BACKGROUND);
    expect(service.enabled()).toBe(true);
  });

  it('turns the background off and persists the choice', () => {
    const service = TestBed.inject(BackgroundService);
    service.setEnabled(false);

    expect(service.enabled()).toBe(false);
    expect(localStorage.getItem(BACKGROUND_STORAGE_KEY)).toBe('off');
  });

  it('toggles back on and persists it', () => {
    const service = TestBed.inject(BackgroundService);
    service.setEnabled(false);
    service.toggle();

    expect(service.enabled()).toBe(true);
    expect(localStorage.getItem(BACKGROUND_STORAGE_KEY)).toBe('on');
  });

  it('restores a stored off preference on construction', () => {
    localStorage.setItem(BACKGROUND_STORAGE_KEY, 'off');
    const service = TestBed.inject(BackgroundService);
    expect(service.enabled()).toBe(false);
  });

  it('keeps the background enabled for unknown stored values', () => {
    localStorage.setItem(BACKGROUND_STORAGE_KEY, 'sideways');
    const service = TestBed.inject(BackgroundService);
    expect(service.enabled()).toBe(true);
  });
});
