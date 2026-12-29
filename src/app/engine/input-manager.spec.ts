import { describe, expect, it } from 'vitest';
import { extractPointerSamples } from './input-manager';

describe('InputManager', () => {
  it('uses coalesced events when available and normalizes pen tilt & pressure', () => {
    const rect = { left: 100, top: 50 };
    const sub1 = {
      clientX: 120,
      clientY: 80,
      pointerType: 'pen',
      pressure: 0.35,
      tiltX: 45,
      tiltY: -90,
      timeStamp: 12,
      button: 0,
      buttons: 1,
    } as unknown as PointerEvent;
    const sub2 = {
      clientX: 130,
      clientY: 95,
      pointerType: 'pen',
      pressure: 1.4,
      tiltX: -120,
      tiltY: 22.5,
      timeStamp: 16,
      button: 5,
      buttons: 32,
    } as unknown as PointerEvent;
    const parent = {
      ...sub2,
      getCoalescedEvents: () => [sub1, sub2],
    } as unknown as PointerEvent;

    const samples = extractPointerSamples(parent, rect);
    expect(samples).toHaveLength(2);
    expect(samples[0]).toEqual({
      screenX: 20,
      screenY: 30,
      pressure: 0.35,
      tiltX: 0.5,
      tiltY: -1,
      timestampMs: 12,
      pointerKind: 1,
      isBarrelEraser: false,
    });
    expect(samples[1].pressure).toBe(1);
    expect(samples[1].tiltX).toBe(-1);
    expect(samples[1].tiltY).toBe(0.25);
    expect(samples[1].isBarrelEraser).toBe(true);
  });

  it('falls back to 0.5 pressure for active mouse drags reporting zero pressure', () => {
    const rect = { left: 0, top: 0 };
    const mouseEvent = {
      clientX: 240,
      clientY: 160,
      pointerType: 'mouse',
      pressure: 0,
      tiltX: 0,
      tiltY: 0,
      timeStamp: 100,
      button: 0,
      buttons: 1,
    } as unknown as PointerEvent;

    const samples = extractPointerSamples(mouseEvent, rect);
    expect(samples).toHaveLength(1);
    expect(samples[0].pointerKind).toBe(0);
    expect(samples[0].pressure).toBe(0.5);
    expect(samples[0].isBarrelEraser).toBe(false);
  });
});
