import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  BACKGROUND_ID_STORAGE_KEY,
  BACKGROUND_STORAGE_KEY,
  BACKGROUNDS,
  BackgroundService,
  DEFAULT_BACKGROUND,
  DEFAULT_BACKGROUND_ID,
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

  it('defaults to animated encrypted characters', () => {
    const service = TestBed.inject(BackgroundService);
    expect(DEFAULT_BACKGROUND_ID).toBe('cipher-rain');
    expect(service.id()).toBe('cipher-rain');
    expect(service.options).toBe(BACKGROUNDS);
    expect(service.options).toHaveLength(4);
  });

  it('switches background style and persists it', () => {
    const service = TestBed.inject(BackgroundService);
    service.setBackground('aurora');

    expect(service.id()).toBe('aurora');
    expect(localStorage.getItem(BACKGROUND_ID_STORAGE_KEY)).toBe('aurora');
  });

  it('restores a valid stored background style', () => {
    localStorage.setItem(BACKGROUND_ID_STORAGE_KEY, 'orbits');
    const service = TestBed.inject(BackgroundService);
    expect(service.id()).toBe('orbits');
  });

  it('ignores an invalid stored background style', () => {
    localStorage.setItem(BACKGROUND_ID_STORAGE_KEY, 'not-a-background');
    const service = TestBed.inject(BackgroundService);
    expect(service.id()).toBe(DEFAULT_BACKGROUND_ID);
  });

  it('keeps the selected style when motion is turned off and on', () => {
    const service = TestBed.inject(BackgroundService);
    service.setBackground('grid');
    service.setEnabled(false);
    expect(service.id()).toBe('grid');
    expect(service.enabled()).toBe(false);
    service.toggle();
    expect(service.id()).toBe('grid');
    expect(service.enabled()).toBe(true);
  });
});
