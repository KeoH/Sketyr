import { describe, expect, it } from 'vitest';
import type { FloatingSelectionState, SymmetryState } from '../core/models';
import { mirrorPointLinear, transformSelectionPoint, worldToScreen } from './camera-math';

describe('camera-math', () => {
  it('mirrors points across arbitrary linear axes and returns original when applied twice', () => {
    const sym: SymmetryState = {
      enabled: true,
      mode: 'linear',
      originX: 40,
      originY: -25,
      angleRad: 0.9,
      radialSegments: 6,
      kaleidoscope: false,
    };
    const p = { x: 120, y: 75 };
    const m = mirrorPointLinear(p.x, p.y, sym);
    const back = mirrorPointLinear(m.x, m.y, sym);
    expect(back.x).toBeCloseTo(p.x, 4);
    expect(back.y).toBeCloseTo(p.y, 4);
  });

  it('transforms floating selection corners with scale, flip, rotation, and translation', () => {
    const sel: FloatingSelectionState = {
      originX: 0,
      originY: 0,
      width: 100,
      height: 60,
      pivotX: 50,
      pivotY: 30,
      transform: {
        tx: 20,
        ty: -10,
        scaleX: 2,
        scaleY: 1,
        rotationRad: Math.PI / 2,
        flipX: false,
        flipY: false,
      },
    };
    const pivotMoved = transformSelectionPoint(50, 30, sel);
    expect(pivotMoved.x).toBeCloseTo(70, 4);
    expect(pivotMoved.y).toBeCloseTo(20, 4);

    // (100, 30) -> dx=50 -> scaled=(100, 0) -> rot90=(0, 100) -> + (70, 20)
    const rightMid = transformSelectionPoint(100, 30, sel);
    expect(rightMid.x).toBeCloseTo(70, 4);
    expect(rightMid.y).toBeCloseTo(120, 4);
  });

  it('projects world origin to viewport center when camera is centered', () => {
    const s = worldToScreen(
      0,
      0,
      { panX: 0, panY: 0, zoom: 1, rotationRad: 0, flipX: false },
      1280,
      720,
    );
    expect(s.x).toBe(640);
    expect(s.y).toBe(360);
  });
});
