import type { CameraState, FloatingSelectionState, SymmetryState } from '../core/models';

export interface Point2D {
  x: number;
  y: number;
}

/** Exact match to `sketyr_core::camera::Camera::world_to_screen`. */
export function worldToScreen(
  wx: number,
  wy: number,
  camera: CameraState,
  vw: number,
  vh: number,
): Point2D {
  const dx = wx - camera.panX;
  const dy = wy - camera.panY;
  const sinR = Math.sin(camera.rotationRad);
  const cosR = Math.cos(camera.rotationRad);
  const rx = dx * cosR - dy * sinR;
  const ry = dx * sinR + dy * cosR;
  const fx = camera.flipX ? -rx : rx;
  return {
    x: vw * 0.5 + fx * camera.zoom,
    y: vh * 0.5 + ry * camera.zoom,
  };
}

/** Exact match to `sketyr_core::transform::FloatingSelection::forward_transform`. */
export function transformSelectionPoint(
  wx: number,
  wy: number,
  sel: FloatingSelectionState,
): Point2D {
  const t = sel.transform;
  const dx = wx - sel.pivotX;
  const dy = wy - sel.pivotY;
  let sx = dx * t.scaleX;
  let sy = dy * t.scaleY;
  if (t.flipX) sx = -sx;
  if (t.flipY) sy = -sy;
  const sinR = Math.sin(t.rotationRad);
  const cosR = Math.cos(t.rotationRad);
  const rx = sx * cosR - sy * sinR;
  const ry = sx * sinR + sy * cosR;
  return {
    x: sel.pivotX + t.tx + rx,
    y: sel.pivotY + t.ty + ry,
  };
}

/** Exact match to `sketyr_core::symmetry::SymmetryConfig::reflect_point_linear`. */
export function mirrorPointLinear(wx: number, wy: number, sym: SymmetryState): Point2D {
  const s = Math.sin(sym.angleRad);
  const c = Math.cos(sym.angleRad);
  const dx = wx - sym.originX;
  const dy = wy - sym.originY;
  const dot = dx * c + dy * s;
  return {
    x: sym.originX + 2 * dot * c - dx,
    y: sym.originY + 2 * dot * s - dy,
  };
}
