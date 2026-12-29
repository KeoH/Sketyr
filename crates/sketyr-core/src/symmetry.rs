use std::f32::consts::{FRAC_PI_2, FRAC_PI_4, PI, TAU};

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SymmetryMode {
    Linear,
    Radial,
}

/// Active world-space symmetry configuration (PRD §3.4).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SymmetryConfig {
    pub enabled: bool,
    pub mode: SymmetryMode,
    pub origin_x: f32,
    pub origin_y: f32,
    pub angle_rad: f32,
    pub radial_segments: u32,
    pub kaleidoscope: bool,
}

impl Default for SymmetryConfig {
    fn default() -> Self {
        Self {
            enabled: false,
            mode: SymmetryMode::Linear,
            origin_x: 0.0,
            origin_y: 0.0,
            angle_rad: FRAC_PI_2, // Vertical mirror axis
            radial_segments: 6,
            kaleidoscope: false,
        }
    }
}

/// Transformed stamp instance emitted by `SymmetryConfig::transform_point`.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct SymmetryInstance {
    pub x: f32,
    pub y: f32,
    pub angle_rad: f32,
    pub tilt_x: f32,
    pub tilt_y: f32,
    pub mirrored: bool,
}

impl SymmetryConfig {
    pub fn sanitized(&mut self) {
        if !self.origin_x.is_finite() {
            self.origin_x = 0.0;
        }
        if !self.origin_y.is_finite() {
            self.origin_y = 0.0;
        }
        if !self.angle_rad.is_finite() {
            self.angle_rad = FRAC_PI_2;
        } else {
            self.angle_rad = wrap_angle(self.angle_rad);
        }
        self.radial_segments = self.radial_segments.clamp(2, 16);
    }

    /// Householder reflection of `(x, y)` across the linear axis passing through
    /// `(origin_x, origin_y)` with direction `(cos(angle_rad), sin(angle_rad))`.
    pub fn reflect_point_linear(&self, x: f32, y: f32) -> (f32, f32) {
        let (s, c) = self.angle_rad.sin_cos();
        let dx = x - self.origin_x;
        let dy = y - self.origin_y;
        let dot = dx * c + dy * s;
        let rx = 2.0 * dot * c - dx;
        let ry = 2.0 * dot * s - dy;
        (self.origin_x + rx, self.origin_y + ry)
    }

    fn reflect_across_angle(
        &self,
        x: f32,
        y: f32,
        brush_angle: f32,
        tilt_x: f32,
        tilt_y: f32,
        axis_angle: f32,
    ) -> SymmetryInstance {
        let (s, c) = axis_angle.sin_cos();
        let dx = x - self.origin_x;
        let dy = y - self.origin_y;
        let dot = dx * c + dy * s;
        let rx = 2.0 * dot * c - dx;
        let ry = 2.0 * dot * s - dy;

        let t_dot = tilt_x * c + tilt_y * s;
        let rtx = 2.0 * t_dot * c - tilt_x;
        let rty = 2.0 * t_dot * s - tilt_y;

        SymmetryInstance {
            x: self.origin_x + rx,
            y: self.origin_y + ry,
            angle_rad: wrap_angle(2.0 * axis_angle - brush_angle),
            tilt_x: rtx,
            tilt_y: rty,
            mirrored: true,
        }
    }

    /// Transforms a brush dab `(x, y, angle_rad, tilt_x, tilt_y)` into all active
    /// symmetry instances (always including the original as element `0`).
    pub fn transform_point(
        &self,
        x: f32,
        y: f32,
        angle_rad: f32,
        tilt_x: f32,
        tilt_y: f32,
    ) -> Vec<SymmetryInstance> {
        let original = SymmetryInstance {
            x,
            y,
            angle_rad,
            tilt_x,
            tilt_y,
            mirrored: false,
        };

        if !self.enabled {
            return vec![original];
        }

        match self.mode {
            SymmetryMode::Linear => {
                vec![
                    original,
                    self.reflect_across_angle(x, y, angle_rad, tilt_x, tilt_y, self.angle_rad),
                ]
            }
            SymmetryMode::Radial => {
                let n = self.radial_segments.clamp(2, 16) as usize;
                let capacity = if self.kaleidoscope { n * 2 } else { n };
                let mut out = Vec::with_capacity(capacity);
                let dx = x - self.origin_x;
                let dy = y - self.origin_y;

                for k in 0..n {
                    let phi = TAU * (k as f32) / (n as f32);
                    let (s, c) = phi.sin_cos();
                    let px = self.origin_x + dx * c - dy * s;
                    let py = self.origin_y + dx * s + dy * c;
                    let rtx = tilt_x * c - tilt_y * s;
                    let rty = tilt_x * s + tilt_y * c;
                    let p_angle = wrap_angle(angle_rad + phi);

                    out.push(SymmetryInstance {
                        x: px,
                        y: py,
                        angle_rad: p_angle,
                        tilt_x: rtx,
                        tilt_y: rty,
                        mirrored: false,
                    });

                    if self.kaleidoscope {
                        out.push(self.reflect_across_angle(
                            px,
                            py,
                            p_angle,
                            rtx,
                            rty,
                            self.angle_rad + phi,
                        ));
                    }
                }
                out
            }
        }
    }

    /// Generates transformed copies of a closed polygon for symmetric Lasso Fill.
    pub fn transform_polygon(&self, points: &[(f32, f32)]) -> Vec<Vec<(f32, f32)>> {
        if !self.enabled || points.is_empty() {
            return vec![points.to_vec()];
        }

        match self.mode {
            SymmetryMode::Linear => {
                let mirrored = points
                    .iter()
                    .map(|&(x, y)| self.reflect_point_linear(x, y))
                    .collect();
                vec![points.to_vec(), mirrored]
            }
            SymmetryMode::Radial => {
                let n = self.radial_segments.clamp(2, 16) as usize;
                let capacity = if self.kaleidoscope { n * 2 } else { n };
                let mut out = Vec::with_capacity(capacity);

                for k in 0..n {
                    let phi = TAU * (k as f32) / (n as f32);
                    let (s, c) = phi.sin_cos();
                    let rotated: Vec<(f32, f32)> = points
                        .iter()
                        .map(|&(x, y)| {
                            let dx = x - self.origin_x;
                            let dy = y - self.origin_y;
                            (
                                self.origin_x + dx * c - dy * s,
                                self.origin_y + dx * s + dy * c,
                            )
                        })
                        .collect();

                    if self.kaleidoscope {
                        let axis = self.angle_rad + phi;
                        let (as_, ac) = axis.sin_cos();
                        let mirrored: Vec<(f32, f32)> = rotated
                            .iter()
                            .map(|&(px, py)| {
                                let dx = px - self.origin_x;
                                let dy = py - self.origin_y;
                                let dot = dx * ac + dy * as_;
                                (
                                    self.origin_x + 2.0 * dot * ac - dx,
                                    self.origin_y + 2.0 * dot * as_ - dy,
                                )
                            })
                            .collect();
                        out.push(rotated);
                        out.push(mirrored);
                    } else {
                        out.push(rotated);
                    }
                }
                out
            }
        }
    }

    /// Defines the symmetry axis from two world points `A` and `B`.
    pub fn set_from_two_points(&mut self, ax: f32, ay: f32, bx: f32, by: f32, snap_45: bool) {
        if !ax.is_finite() || !ay.is_finite() || !bx.is_finite() || !by.is_finite() {
            return;
        }
        let dx = bx - ax;
        let dy = by - ay;
        if dx * dx + dy * dy <= 1e-4 {
            return;
        }
        self.origin_x = (ax + bx) * 0.5;
        self.origin_y = (ay + by) * 0.5;
        let raw_angle = dy.atan2(dx);
        if snap_45 {
            self.set_angle_snapped(raw_angle, FRAC_PI_4);
        } else {
            self.angle_rad = wrap_angle(raw_angle);
        }
    }

    pub fn set_angle_snapped(&mut self, rad: f32, snap_step_rad: f32) {
        if !rad.is_finite() {
            return;
        }
        let value = if snap_step_rad.is_finite() && snap_step_rad > 0.0 {
            (rad / snap_step_rad).round() * snap_step_rad
        } else {
            rad
        };
        self.angle_rad = wrap_angle(value);
    }
}

fn wrap_angle(rad: f32) -> f32 {
    let mut a = (rad + PI).rem_euclid(TAU) - PI;
    if a <= -PI {
        a = PI;
    }
    a
}
