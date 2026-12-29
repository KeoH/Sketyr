use std::collections::HashMap;
use std::f32::consts::TAU;

use crate::document::{Document, LayerKind};
use crate::history::{extract_tile_rect, HistoryEntry, HistoryStack, TilePatch};
use crate::tiles::{DirtyRect, Tile, TileCoord, TILE_SIZE};

use super::grain::sample_grain;
use super::params::{eval_linear_curve, BrushColor, BrushPreset, BrushTool, PointerKind};
use super::stabilizer::{StrokeInput, StrokeStabilizer};

#[derive(Debug, Clone)]
struct XorShift64 {
    state: u64,
}

impl XorShift64 {
    fn new(seed: u64) -> Self {
        let s = if seed == 0 {
            0x9e37_79b9_7f4a_7c15
        } else {
            seed
        };
        Self { state: s }
    }

    fn next_u64(&mut self) -> u64 {
        let mut x = self.state;
        x ^= x >> 12;
        x ^= x << 25;
        x ^= x >> 27;
        self.state = x;
        x.wrapping_mul(0x2545_f491_4f6c_dd1d)
    }

    /// Returns a value uniformly distributed in `[-1.0, 1.0]`.
    fn next_signed(&mut self) -> f32 {
        let bits = (self.next_u64() >> 40) as u32;
        let norm = (bits as f32) / ((1u32 << 24) as f32);
        norm * 2.0 - 1.0
    }
}

struct ActiveStroke {
    layer_index: usize,
    preset: BrushPreset,
    color: BrushColor,
    alpha_lock: bool,
    stabilizer: StrokeStabilizer,
    last_emitted: StrokeInput,
    last_raw_for_velocity: StrokeInput,
    distance_carry: f32,
    smoothed_velocity: f32,
    rng: XorShift64,
    before_tiles: HashMap<TileCoord, Option<Tile>>,
    touched_rects: HashMap<TileCoord, DirtyRect>,
    stroke_masks: HashMap<TileCoord, Vec<u8>>,
}

/// Stateful incremental brush rasterizer operating directly on `Document` sparse tiles.
#[derive(Default)]
pub struct StrokeEngine {
    active: Option<ActiveStroke>,
}

impl StrokeEngine {
    pub fn new() -> Self {
        Self { active: None }
    }

    pub fn is_active(&self) -> bool {
        self.active.is_some()
    }

    pub fn begin_stroke(
        &mut self,
        doc: &mut Document,
        preset: BrushPreset,
        color: BrushColor,
        input: StrokeInput,
        seed: u64,
    ) -> bool {
        if self.active.is_some() {
            self.cancel_stroke(doc);
        }

        let layer_index = doc.active_layer_index;
        let Some(layer) = doc.layers.get(layer_index) else {
            return false;
        };
        if layer.locked || !layer.visible {
            return false;
        }
        let LayerKind::Raster { alpha_lock } = layer.kind;

        let clean_preset = preset.sanitized();
        let clean_input = input.sanitized();
        let stabilizer = StrokeStabilizer::new(clean_preset.stroke.stabilizer, clean_input);

        let mut stroke = ActiveStroke {
            layer_index,
            preset: clean_preset,
            color,
            alpha_lock,
            stabilizer,
            last_emitted: clean_input,
            last_raw_for_velocity: clean_input,
            distance_carry: 0.0,
            smoothed_velocity: 0.0,
            rng: XorShift64::new(seed),
            before_tiles: HashMap::new(),
            touched_rects: HashMap::new(),
            stroke_masks: HashMap::new(),
        };

        Self::stamp_at(doc, &mut stroke, clean_input, 0.0);
        self.active = Some(stroke);
        true
    }

    pub fn push_point(&mut self, doc: &mut Document, input: StrokeInput) {
        let Some(stroke) = self.active.as_mut() else {
            return;
        };
        let clean = input.sanitized();

        // Update normalized smoothed velocity for mouse/touch dynamics fallback.
        let dt = (clean.timestamp_ms - stroke.last_raw_for_velocity.timestamp_ms).clamp(1.0, 100.0);
        let vdx = clean.x - stroke.last_raw_for_velocity.x;
        let vdy = clean.y - stroke.last_raw_for_velocity.y;
        let dist = (vdx * vdx + vdy * vdy).sqrt();
        let speed_norm = ((dist as f64) / dt / 2.5).clamp(0.0, 1.0) as f32;
        stroke.smoothed_velocity = stroke.smoothed_velocity * 0.72 + speed_norm * 0.28;
        stroke.last_raw_for_velocity = clean;

        if let Some(smoothed) = stroke.stabilizer.push(clean) {
            Self::emit_segment(doc, stroke, smoothed);
        }
    }

    pub fn end_stroke(&mut self, doc: &mut Document, history: &mut HistoryStack) -> bool {
        let Some(mut stroke) = self.active.take() else {
            return false;
        };

        let tail_points = stroke.stabilizer.flush();
        for point in tail_points {
            Self::emit_segment(doc, &mut stroke, point);
        }

        let Some(layer) = doc.layers.get_mut(stroke.layer_index) else {
            return false;
        };

        // Release any tile that became completely transparent (e.g. after erasing).
        let mut coords: Vec<TileCoord> = stroke.touched_rects.keys().copied().collect();
        coords.sort();

        let mut patches = Vec::with_capacity(coords.len());
        for coord in coords {
            let rect = stroke.touched_rects[&coord];
            layer.tiles.prune_if_empty(coord);

            let before_tile = stroke.before_tiles.get(&coord).and_then(|t| t.as_ref());
            let after_tile = layer.tiles.get(&coord);

            let existed_before = before_tile.is_some();
            let existed_after = after_tile.is_some();

            if !existed_before && !existed_after {
                continue;
            }

            let before_rgba = before_tile
                .map(|t| extract_tile_rect(t, rect))
                .unwrap_or_default();
            let after_rgba = after_tile
                .map(|t| extract_tile_rect(t, rect))
                .unwrap_or_default();

            if existed_before == existed_after && before_rgba == after_rgba {
                continue;
            }

            patches.push(TilePatch {
                layer_id: layer.id.clone(),
                coord,
                rect,
                existed_before,
                existed_after,
                before_rgba,
                after_rgba,
            });
        }

        if patches.is_empty() {
            return false;
        }

        let label = match stroke.preset.tool {
            BrushTool::Brush => format!("Trazo: {}", stroke.preset.name),
            BrushTool::Eraser => format!("Borrar: {}", stroke.preset.name),
        };
        history.push(HistoryEntry::new(label, patches));
        true
    }

    pub fn cancel_stroke(&mut self, doc: &mut Document) {
        let Some(stroke) = self.active.take() else {
            return;
        };
        let Some(layer) = doc.layers.get_mut(stroke.layer_index) else {
            return;
        };

        for (coord, before) in stroke.before_tiles {
            match before {
                Some(tile) => layer.tiles.insert_tile(coord, tile),
                None => {
                    layer.tiles.remove_tile(coord);
                }
            }
        }
    }

    fn emit_segment(doc: &mut Document, stroke: &mut ActiveStroke, target: StrokeInput) {
        let start = stroke.last_emitted;
        let dx = target.x - start.x;
        let dy = target.y - start.y;
        let seg_len = (dx * dx + dy * dy).sqrt();
        if seg_len <= 1e-4 {
            return;
        }

        let stroke_angle = dy.atan2(dx);
        let spacing = stroke.preset.stroke.spacing.clamp(0.04, 2.0);
        let base_step = (stroke.preset.stroke.size_px * spacing).max(0.5);

        let mut traveled = stroke.distance_carry;
        while traveled + base_step <= seg_len {
            traveled += base_step;
            let t = traveled / seg_len;
            let sample = StrokeInput {
                x: start.x + dx * t,
                y: start.y + dy * t,
                pressure: start.pressure + (target.pressure - start.pressure) * t,
                tilt_x: start.tilt_x + (target.tilt_x - start.tilt_x) * t,
                tilt_y: start.tilt_y + (target.tilt_y - start.tilt_y) * t,
                timestamp_ms: start.timestamp_ms
                    + (target.timestamp_ms - start.timestamp_ms) * (t as f64),
                pointer_kind: target.pointer_kind,
            };
            Self::stamp_at(doc, stroke, sample, stroke_angle);
        }

        stroke.distance_carry = seg_len - traveled;
        stroke.last_emitted = target;
    }

    fn stamp_at(
        doc: &mut Document,
        stroke: &mut ActiveStroke,
        input: StrokeInput,
        stroke_angle: f32,
    ) {
        let preset = &stroke.preset;
        let dyn_cfg = &preset.dynamics;

        let (size_scale, flow_scale, opacity_scale) = match input.pointer_kind {
            PointerKind::Pen => {
                let s = eval_linear_curve(dyn_cfg.pressure_to_size, input.pressure);
                let f = eval_linear_curve(dyn_cfg.pressure_to_flow, input.pressure);
                (s, f, 1.0)
            }
            PointerKind::Mouse | PointerKind::Touch => {
                let s = eval_linear_curve(
                    dyn_cfg.velocity_fallback_to_size,
                    stroke.smoothed_velocity,
                );
                let o = eval_linear_curve(
                    dyn_cfg.velocity_fallback_to_opacity,
                    stroke.smoothed_velocity,
                );
                (s, 1.0, o)
            }
        };

        let mut diameter = (preset.stroke.size_px * size_scale).max(0.5);
        if preset.scatter.size_jitter > 0.0 {
            let jitter = 1.0 + stroke.rng.next_signed() * preset.scatter.size_jitter * 0.5;
            diameter = (diameter * jitter).max(0.5);
        }

        let mut cx = input.x;
        let mut cy = input.y;
        if preset.scatter.position_jitter > 0.0 {
            let spread = diameter * preset.scatter.position_jitter;
            cx += stroke.rng.next_signed() * spread;
            cy += stroke.rng.next_signed() * spread;
        }

        let mut angle = if preset.tip.follow_stroke_angle {
            stroke_angle + preset.tip.angle_rad
        } else {
            preset.tip.angle_rad
        };
        if preset.scatter.angle_jitter_rad > 0.0 {
            angle += stroke.rng.next_signed() * preset.scatter.angle_jitter_rad;
        }

        let instances =
            doc.symmetry
                .transform_point(cx, cy, angle, input.tilt_x, input.tilt_y);

        let rx = (diameter * 0.5).max(0.25);
        let hardness = preset.tip.hardness.clamp(0.0, 1.0);
        let soft_span = (1.0 - hardness).max(1.0 / rx.max(1.0));
        let soft_start = (1.0 - soft_span).max(0.0);

        let opacity_eff = (preset.stroke.opacity * opacity_scale).clamp(0.0, 1.0);
        let flow_eff = (preset.stroke.flow * flow_scale).clamp(0.0, 1.0);
        let accumulate = preset.stroke.accumulate_per_stroke;
        let is_eraser = matches!(preset.tool, BrushTool::Eraser);

        if is_eraser && stroke.alpha_lock {
            return;
        }

        let grain_active = preset.grain.enabled && preset.grain.intensity > 0.001;
        let grain_id = preset.grain.builtin_id.as_str();
        let grain_intensity = preset.grain.intensity;
        let grain_scale = preset.grain.scale;

        let src_r = stroke.color.r as f32 / 255.0;
        let src_g = stroke.color.g as f32 / 255.0;
        let src_b = stroke.color.b as f32 / 255.0;
        let src_color_a = stroke.color.a as f32 / 255.0;

        let Some(layer) = doc.layers.get_mut(stroke.layer_index) else {
            return;
        };

        let tile_size_i = TILE_SIZE as i32;

        for inst in instances {
            let icx = inst.x;
            let icy = inst.y;
            let tilt_mag = match input.pointer_kind {
                PointerKind::Pen => (inst.tilt_x * inst.tilt_x + inst.tilt_y * inst.tilt_y)
                    .sqrt()
                    .clamp(0.0, 1.0),
                PointerKind::Mouse | PointerKind::Touch => 0.0,
            };
            let roundness =
                (preset.tip.roundness * (1.0 - dyn_cfg.tilt_to_roundness * tilt_mag * 0.6))
                    .clamp(0.05, 1.0);
            let ry = (rx * roundness).max(0.25);

            let inv_rx = 1.0 / rx;
            let inv_ry = 1.0 / ry;
            let (sin_a, cos_a) = inst.angle_rad.sin_cos();

            // Conservative world-space AABB for rotated ellipse (+1px anti-aliasing margin).
            let bound_r = rx.max(ry) + 1.0;
            let min_wx = (icx - bound_r).floor() as i32;
            let max_wx = (icx + bound_r).ceil() as i32;
            let min_wy = (icy - bound_r).floor() as i32;
            let max_wy = (icy + bound_r).ceil() as i32;

            let min_tx = min_wx.div_euclid(tile_size_i);
            let max_tx = max_wx.div_euclid(tile_size_i);
            let min_ty = min_wy.div_euclid(tile_size_i);
            let max_ty = max_wy.div_euclid(tile_size_i);

            for ty in min_ty..=max_ty {
                for tx in min_tx..=max_tx {
                    let coord = TileCoord::new(tx, ty);
                    let tile_origin_x = tx * tile_size_i;
                    let tile_origin_y = ty * tile_size_i;

                    let local_min_x = (min_wx - tile_origin_x).clamp(0, tile_size_i - 1) as u32;
                    let local_max_x = (max_wx - tile_origin_x).clamp(0, tile_size_i - 1) as u32;
                    let local_min_y = (min_wy - tile_origin_y).clamp(0, tile_size_i - 1) as u32;
                    let local_max_y = (max_wy - tile_origin_y).clamp(0, tile_size_i - 1) as u32;

                    if local_min_x > local_max_x || local_min_y > local_max_y {
                        continue;
                    }

                    // Skip empty tiles when erasing or when alpha_lock is active.
                    if (is_eraser || stroke.alpha_lock) && layer.tiles.get(&coord).is_none() {
                        continue;
                    }

                    // Lazily capture tile state before first mutation during this stroke.
                    stroke
                        .before_tiles
                        .entry(coord)
                        .or_insert_with(|| layer.tiles.get(&coord).cloned());

                    let mut mutated = false;
                    let mut dirt_min_x = u32::MAX;
                    let mut dirt_min_y = u32::MAX;
                    let mut dirt_max_x = 0u32;
                    let mut dirt_max_y = 0u32;

                    let tile = layer.tiles.get_or_insert_mut(coord);
                    let mut mask_mut = if !accumulate {
                        Some(
                            stroke
                                .stroke_masks
                                .entry(coord)
                                .or_insert_with(|| vec![0u8; TILE_SIZE * TILE_SIZE]),
                        )
                    } else {
                        None
                    };
                    let before_ref = stroke.before_tiles.get(&coord).and_then(|b| b.as_ref());

                    for ly in local_min_y..=local_max_y {
                        let wy = (tile_origin_y + ly as i32) as f32 + 0.5;
                        let dy = wy - icy;
                        for lx in local_min_x..=local_max_x {
                            let wx = (tile_origin_x + lx as i32) as f32 + 0.5;
                            let dx = wx - icx;

                            // Rotate into ellipse local coordinates.
                            let ex = (dx * cos_a + dy * sin_a) * inv_rx;
                            let ey = (-dx * sin_a + dy * cos_a) * inv_ry;
                            let dist = (ex * ex + ey * ey).sqrt();
                            if dist >= 1.0 {
                                continue;
                            }

                            let mut falloff = if dist <= soft_start {
                                1.0
                            } else {
                                let u = ((dist - soft_start) / soft_span).clamp(0.0, 1.0);
                                1.0 - (u * u * (3.0 - 2.0 * u))
                            };

                            if grain_active {
                                let g = sample_grain(grain_id, wx, wy, grain_scale);
                                falloff *= 1.0 - grain_intensity + grain_intensity * g;
                            }

                            let dab_flow = (falloff * flow_eff).clamp(0.0, 1.0);
                            if dab_flow <= 0.001 {
                                continue;
                            }

                            let px_idx = (ly as usize) * TILE_SIZE + (lx as usize);
                            let byte_idx = px_idx * 4;

                            let slice = tile.as_mut_slice();
                            let dst_r = slice[byte_idx] as f32 / 255.0;
                            let dst_g = slice[byte_idx + 1] as f32 / 255.0;
                            let dst_b = slice[byte_idx + 2] as f32 / 255.0;
                            let dst_a = slice[byte_idx + 3] as f32 / 255.0;

                            let (out_r, out_g, out_b, out_a) = if accumulate {
                                if is_eraser {
                                    if dst_a <= 0.0 {
                                        continue;
                                    }
                                    let src_a = (dab_flow * opacity_eff).clamp(0.0, 1.0);
                                    let keep = 1.0 - src_a;
                                    (dst_r * keep, dst_g * keep, dst_b * keep, dst_a * keep)
                                } else if stroke.alpha_lock {
                                    if dst_a <= 0.0 {
                                        continue;
                                    }
                                    let src_a =
                                        (dab_flow * opacity_eff * src_color_a).clamp(0.0, 1.0);
                                    let inv_a = 1.0 - src_a;
                                    (
                                        src_r * src_a * dst_a + dst_r * inv_a,
                                        src_g * src_a * dst_a + dst_g * inv_a,
                                        src_b * src_a * dst_a + dst_b * inv_a,
                                        dst_a,
                                    )
                                } else {
                                    let src_a =
                                        (dab_flow * opacity_eff * src_color_a).clamp(0.0, 1.0);
                                    let inv_a = 1.0 - src_a;
                                    (
                                        src_r * src_a + dst_r * inv_a,
                                        src_g * src_a + dst_g * inv_a,
                                        src_b * src_a + dst_b * inv_a,
                                        src_a + dst_a * inv_a,
                                    )
                                }
                            } else {
                                let mask = mask_mut.as_deref_mut().expect("mask allocated");
                                let old_q = mask[px_idx];
                                let old_m = old_q as f32 / 255.0;
                                let new_m = (old_m + dab_flow * (1.0 - old_m)).clamp(0.0, 1.0);
                                let mut new_q = (new_m * 255.0).round() as u8;
                                if dab_flow * (1.0 - old_m) > 0.002
                                    && new_q == old_q
                                    && old_q < 255
                                {
                                    new_q = old_q + 1;
                                }
                                if new_q <= old_q {
                                    continue;
                                }
                                mask[px_idx] = new_q;
                                let a_eff = (new_q as f32 / 255.0) * opacity_eff;

                                let base_px = before_ref
                                    .map(|bt| bt.get_pixel(lx, ly))
                                    .unwrap_or([0, 0, 0, 0]);
                                let br = base_px[0] as f32 / 255.0;
                                let bg = base_px[1] as f32 / 255.0;
                                let bb = base_px[2] as f32 / 255.0;
                                let ba = base_px[3] as f32 / 255.0;

                                if is_eraser {
                                    if ba <= 0.0 {
                                        continue;
                                    }
                                    let keep = 1.0 - a_eff;
                                    (br * keep, bg * keep, bb * keep, ba * keep)
                                } else if stroke.alpha_lock {
                                    if ba <= 0.0 {
                                        continue;
                                    }
                                    let sa = (a_eff * src_color_a).clamp(0.0, 1.0);
                                    let inv_a = 1.0 - sa;
                                    (
                                        src_r * sa * ba + br * inv_a,
                                        src_g * sa * ba + bg * inv_a,
                                        src_b * sa * ba + bb * inv_a,
                                        ba,
                                    )
                                } else {
                                    let sa = (a_eff * src_color_a).clamp(0.0, 1.0);
                                    let inv_a = 1.0 - sa;
                                    (
                                        src_r * sa + br * inv_a,
                                        src_g * sa + bg * inv_a,
                                        src_b * sa + bb * inv_a,
                                        sa + ba * inv_a,
                                    )
                                }
                            };

                            let nr = (out_r.clamp(0.0, 1.0) * 255.0).round() as u8;
                            let ng = (out_g.clamp(0.0, 1.0) * 255.0).round() as u8;
                            let nb = (out_b.clamp(0.0, 1.0) * 255.0).round() as u8;
                            let na = (out_a.clamp(0.0, 1.0) * 255.0).round() as u8;

                            if slice[byte_idx] != nr
                                || slice[byte_idx + 1] != ng
                                || slice[byte_idx + 2] != nb
                                || slice[byte_idx + 3] != na
                            {
                                slice[byte_idx] = nr;
                                slice[byte_idx + 1] = ng;
                                slice[byte_idx + 2] = nb;
                                slice[byte_idx + 3] = na;
                                mutated = true;
                                dirt_min_x = dirt_min_x.min(lx);
                                dirt_min_y = dirt_min_y.min(ly);
                                dirt_max_x = dirt_max_x.max(lx);
                                dirt_max_y = dirt_max_y.max(ly);
                            }
                        }
                    }

                    if mutated {
                        let rect = DirtyRect {
                            x: dirt_min_x,
                            y: dirt_min_y,
                            width: dirt_max_x - dirt_min_x + 1,
                            height: dirt_max_y - dirt_min_y + 1,
                        };
                        layer.tiles.mark_dirty(coord, rect);
                        stroke
                            .touched_rects
                            .entry(coord)
                            .and_modify(|existing| *existing = existing.union(rect))
                            .or_insert(rect);
                    }
                }
            }
        }
    }
}

/// Ensures angles wrap nicely (utility available to tests/consumers).
#[allow(dead_code)]
pub fn normalize_angle_tau(angle: f32) -> f32 {
    angle.rem_euclid(TAU)
}
