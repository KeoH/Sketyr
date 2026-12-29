use std::f32::consts::{PI, TAU};

use serde::{Deserialize, Serialize};

use crate::tiles::{world_to_tile, TileRange};

pub const MIN_ZOOM: f32 = 0.05;
pub const MAX_ZOOM: f32 = 32.0;

/// Axis-aligned rectangle in world coordinates.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorldRect {
    pub min_x: f32,
    pub min_y: f32,
    pub max_x: f32,
    pub max_y: f32,
}

/// 2D infinite canvas camera with pan, zoom, rotation, and non-destructive horizontal flip.
///
/// Exact transform order (`World -> Screen`), centered on `(vw * 0.5, vh * 0.5)`:
/// 1. Translate: `d = world - pan`
/// 2. Rotate by `rotation_rad`: `r = R(rotation_rad) * d`
/// 3. Optional horizontal flip: `f = (flip_x ? -r.x : r.x, r.y)`
/// 4. Scale by `zoom` and shift to viewport center: `screen = center + f * zoom`
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Camera {
    pub pan_x: f32,
    pub pan_y: f32,
    pub zoom: f32,
    pub rotation_rad: f32,
    pub flip_x: bool,
}

impl Default for Camera {
    fn default() -> Self {
        Self {
            pan_x: 0.0,
            pan_y: 0.0,
            zoom: 1.0,
            rotation_rad: 0.0,
            flip_x: false,
        }
    }
}

impl Camera {
    pub fn world_to_screen(&self, wx: f32, wy: f32, vw: f32, vh: f32) -> (f32, f32) {
        let dx = wx - self.pan_x;
        let dy = wy - self.pan_y;
        let (sin_r, cos_r) = self.rotation_rad.sin_cos();
        let rx = dx * cos_r - dy * sin_r;
        let ry = dx * sin_r + dy * cos_r;
        let fx = if self.flip_x { -rx } else { rx };
        let cx = vw * 0.5;
        let cy = vh * 0.5;
        (cx + fx * self.zoom, cy + ry * self.zoom)
    }

    pub fn screen_to_world(&self, sx: f32, sy: f32, vw: f32, vh: f32) -> (f32, f32) {
        let cx = vw * 0.5;
        let cy = vh * 0.5;
        let fx = (sx - cx) / self.zoom;
        let fy = (sy - cy) / self.zoom;
        let rx = if self.flip_x { -fx } else { fx };
        let ry = fy;
        let (sin_r, cos_r) = self.rotation_rad.sin_cos();
        let dx = rx * cos_r + ry * sin_r;
        let dy = -rx * sin_r + ry * cos_r;
        (self.pan_x + dx, self.pan_y + dy)
    }

    /// Pans the camera so grabbing the canvas follows the pointer 1:1 regardless
    /// of current zoom, rotation, or horizontal flip.
    pub fn pan_by_screen_delta(&mut self, delta_sx: f32, delta_sy: f32) {
        let fx = -delta_sx / self.zoom;
        let fy = -delta_sy / self.zoom;
        let rx = if self.flip_x { -fx } else { fx };
        let ry = fy;
        let (sin_r, cos_r) = self.rotation_rad.sin_cos();
        self.pan_x += rx * cos_r + ry * sin_r;
        self.pan_y += -rx * sin_r + ry * cos_r;
    }

    /// Scales zoom by `factor`, keeping the world point under `(sx, sy)` anchored.
    pub fn zoom_at_screen_point(&mut self, factor: f32, sx: f32, sy: f32, vw: f32, vh: f32) {
        if !factor.is_finite() || factor <= 0.0 {
            return;
        }
        let (anchor_wx, anchor_wy) = self.screen_to_world(sx, sy, vw, vh);
        self.zoom = (self.zoom * factor).clamp(MIN_ZOOM, MAX_ZOOM);
        let (after_wx, after_wy) = self.screen_to_world(sx, sy, vw, vh);
        self.pan_x += anchor_wx - after_wx;
        self.pan_y += anchor_wy - after_wy;
    }

    pub fn rotate_by(&mut self, delta_rad: f32) {
        if !delta_rad.is_finite() {
            return;
        }
        self.rotation_rad = wrap_angle(self.rotation_rad + delta_rad);
    }

    pub fn set_rotation_snapped(&mut self, target_rad: f32, snap_step_rad: f32) {
        if !target_rad.is_finite() {
            return;
        }
        let value = if snap_step_rad.is_finite() && snap_step_rad > 0.0 {
            (target_rad / snap_step_rad).round() * snap_step_rad
        } else {
            target_rad
        };
        self.rotation_rad = wrap_angle(value);
    }

    pub fn reset_rotation(&mut self) {
        self.rotation_rad = 0.0;
    }

    pub fn toggle_flip_x(&mut self) {
        self.flip_x = !self.flip_x;
    }

    pub fn reset(&mut self) {
        *self = Self::default();
    }

    /// Returns the world-space AABB enclosing all 4 viewport corners.
    pub fn visible_world_aabb(&self, vw: f32, vh: f32) -> WorldRect {
        let corners = [
            self.screen_to_world(0.0, 0.0, vw, vh),
            self.screen_to_world(vw, 0.0, vw, vh),
            self.screen_to_world(vw, vh, vw, vh),
            self.screen_to_world(0.0, vh, vw, vh),
        ];
        let mut min_x = f32::INFINITY;
        let mut min_y = f32::INFINITY;
        let mut max_x = f32::NEG_INFINITY;
        let mut max_y = f32::NEG_INFINITY;
        for (x, y) in corners {
            min_x = min_x.min(x);
            min_y = min_y.min(y);
            max_x = max_x.max(x);
            max_y = max_y.max(y);
        }
        WorldRect {
            min_x,
            min_y,
            max_x,
            max_y,
        }
    }

    /// Returns the inclusive tile coordinate range intersecting the visible viewport.
    pub fn visible_tile_range(&self, vw: f32, vh: f32) -> TileRange {
        let aabb = self.visible_world_aabb(vw, vh);
        let (min_coord, _, _) = world_to_tile(aabb.min_x, aabb.min_y);
        let (max_coord, _, _) = world_to_tile(aabb.max_x, aabb.max_y);
        TileRange {
            min_tx: min_coord.tx,
            max_tx: max_coord.tx,
            min_ty: min_coord.ty,
            max_ty: max_coord.ty,
        }
    }
}

fn wrap_angle(rad: f32) -> f32 {
    let mut a = (rad + PI).rem_euclid(TAU) - PI;
    if a <= -PI {
        a = PI;
    }
    a
}
