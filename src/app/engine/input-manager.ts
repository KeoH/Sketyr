import type { PointerKindCode } from '../core/models';

export interface NormalizedPointerSample {
  screenX: number;
  screenY: number;
  pressure: number;
  tiltX: number;
  tiltY: number;
  timestampMs: number;
  pointerKind: PointerKindCode;
  isBarrelEraser: boolean;
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

function mapPointerKind(pointerType: string): PointerKindCode {
  if (pointerType === 'pen') return 1;
  if (pointerType === 'touch') return 2;
  return 0;
}

function normalizeSample(
  sample: PointerEvent,
  parent: PointerEvent,
  rect: Pick<DOMRect, 'left' | 'top'>,
): NormalizedPointerSample {
  const pointerType = sample.pointerType || parent.pointerType || 'mouse';
  const pointerKind = mapPointerKind(pointerType);
  const buttons = sample.buttons || parent.buttons;
  const button = sample.button ?? parent.button;

  const rawPressure = Number.isFinite(sample.pressure) ? sample.pressure : 0;
  const pressure =
    pointerKind !== 1 && rawPressure === 0 && buttons > 0 ? 0.5 : clamp(rawPressure, 0, 1);

  const tiltX = clamp((sample.tiltX ?? parent.tiltX ?? 0) / 90, -1, 1);
  const tiltY = clamp((sample.tiltY ?? parent.tiltY ?? 0) / 90, -1, 1);
  const isBarrelEraser = pointerKind === 1 && (button === 5 || (buttons & 32) !== 0);

  return {
    screenX: sample.clientX - rect.left,
    screenY: sample.clientY - rect.top,
    pressure,
    tiltX,
    tiltY,
    timestampMs: Number.isFinite(sample.timeStamp) ? sample.timeStamp : parent.timeStamp || 0,
    pointerKind,
    isBarrelEraser,
  };
}

/**
 * Extracts normalized samples from a DOM `PointerEvent`, preferring
 * `getCoalescedEvents()` when available for dense graphics tablet strokes.
 */
export function extractPointerSamples(
  event: PointerEvent,
  rect: Pick<DOMRect, 'left' | 'top'>,
): NormalizedPointerSample[] {
  const coalesced =
    typeof event.getCoalescedEvents === 'function' ? event.getCoalescedEvents() : [];

  if (coalesced && coalesced.length > 0) {
    return coalesced.map((ev) => normalizeSample(ev, event, rect));
  }

  return [normalizeSample(event, event, rect)];
}
