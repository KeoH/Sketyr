use std::collections::HashMap;

use serde::{Deserialize, Serialize};

use crate::document::{Document, LayerKind};
use crate::history::{extract_tile_rect, HistoryEntry, HistoryStack, TilePatch};
use crate::lasso::scanline_intersections;
use crate::tiles::{DirtyRect, Tile, TileCoord, TILE_SIZE};

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TransformParams {
    pub tx: f32,
    pub ty: f32,
    pub scale_x: f32,
    pub scale_y: f32,
    pub rotation_rad: f32,
    pub flip_x: bool,
    pub flip_y: bool,
}

impl Default for TransformParams {
    fn default() -> Self {
        Self {
            tx: 0.0,
            ty: 0.0,
            scale_x: 1.0,
            scale_y: 1.0,
            rotation_rad: 0.0,
            flip_x: false,
            flip_y: false,
        }
    }
}

impl TransformParams {
    pub fn sanitized(mut self) -> Self {
        if !self.tx.is_finite() {
            self.tx = 0.0;
        }
        if !self.ty.is_finite() {
            self.ty = 0.0;
        }
        self.scale_x = if self.scale_x.is_finite() {
            self.scale_x.clamp(0.05, 20.0)
        } else {
            1.0
        };
        self.scale_y = if self.scale_y.is_finite() {
            self.scale_y.clamp(0.05, 20.0)
        } else {
            1.0
        };
        if !self.rotation_rad.is_finite() {
            self.rotation_rad = 0.0;
        }
        self
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FloatingSelectionInfo {
    pub origin_x: i32,
    pub origin_y: i32,
    pub width: u32,
    pub height: u32,
    pub pivot_x: f32,
    pub pivot_y: f32,
    pub transform: TransformParams,
}

/// Extracted floating pixel buffer supporting live GPU preview and atomic
/// bilinear-resampled commit into the active raster layer (PRD §3.6, RF-10).
#[derive(Debug, Clone)]
pub struct FloatingSelection {
    layer_index: usize,
    origin_x: i32,
    origin_y: i32,
    width: u32,
    height: u32,
    pivot_x: f32,
    pivot_y: f32,
    rgba: Vec<u8>, // Premultiplied RGBA8
    transform: TransformParams,
    before_tiles: HashMap<TileCoord, Option<Tile>>,
    touched_rects: HashMap<TileCoord, DirtyRect>,
}

impl FloatingSelection {
    /// Extracts all non-transparent pixels inside `polygon` from the active layer,
    /// clearing them in-place for live transformation preview.
    pub fn extract_from_lasso(doc: &mut Document, polygon: &[(f32, f32)]) -> Option<Self> {
        if polygon.len() < 3 {
            return None;
        }
        let layer_index = doc.active_layer_index;
        let layer = doc.layers.get_mut(layer_index)?;
        if layer.locked || !layer.visible {
            return None;
        }
        if !matches!(layer.kind, LayerKind::Raster { .. }) {
            return None;
        }

        let mut min_x = f32::INFINITY;
        let mut min_y = f32::INFINITY;
        let mut max_x = f32::NEG_INFINITY;
        let mut max_y = f32::NEG_INFINITY;
        for &(px, py) in polygon {
            if !px.is_finite() || !py.is_finite() {
                continue;
            }
            min_x = min_x.min(px);
            min_y = min_y.min(py);
            max_x = max_x.max(px);
            max_y = max_y.max(py);
        }
        if !min_x.is_finite() || !min_y.is_finite() {
            return None;
        }

        let scan_min_x = min_x.floor() as i32;
        let scan_max_x = max_x.ceil() as i32;
        let scan_min_y = min_y.floor() as i32;
        let scan_max_y = max_y.ceil() as i32;

        // First pass: find tight bounding box of non-transparent pixels inside the lasso.
        let mut tight_min_x = i32::MAX;
        let mut tight_min_y = i32::MAX;
        let mut tight_max_x = i32::MIN;
        let mut tight_max_y = i32::MIN;
        let mut hits: Vec<(i32, i32, [u8; 4])> = Vec::new();
        let mut intersections = Vec::with_capacity(64);

        for wy in scan_min_y..=scan_max_y {
            scanline_intersections(polygon, wy as f32 + 0.5, &mut intersections);
            for pair in intersections.chunks_exact(2) {
                let x0 = (pair[0] - 0.5).ceil().max(scan_min_x as f32) as i32;
                let x1 = (pair[1] - 0.5).floor().min(scan_max_x as f32) as i32;
                for wx in x0..=x1 {
                    let px = layer.tiles.get_pixel_world(wx, wy);
                    if px[3] > 0 {
                        tight_min_x = tight_min_x.min(wx);
                        tight_min_y = tight_min_y.min(wy);
                        tight_max_x = tight_max_x.max(wx);
                        tight_max_y = tight_max_y.max(wy);
                        hits.push((wx, wy, px));
                    }
                }
            }
        }

        if hits.is_empty() {
            return None;
        }

        let width = (tight_max_x - tight_min_x + 1) as u32;
        let height = (tight_max_y - tight_min_y + 1) as u32;
        let mut rgba = vec![0u8; (width as usize) * (height as usize) * 4];
        let mut before_tiles: HashMap<TileCoord, Option<Tile>> = HashMap::new();
        let mut touched_rects: HashMap<TileCoord, DirtyRect> = HashMap::new();
        let tile_size_i = TILE_SIZE as i32;

        for (wx, wy, px) in hits {
            let local_x = (wx - tight_min_x) as usize;
            let local_y = (wy - tight_min_y) as usize;
            let dst_idx = (local_y * (width as usize) + local_x) * 4;
            rgba[dst_idx..dst_idx + 4].copy_from_slice(&px);

            let coord = TileCoord::new(wx.div_euclid(tile_size_i), wy.div_euclid(tile_size_i));
            let lx = wx.rem_euclid(tile_size_i) as u32;
            let ly = wy.rem_euclid(tile_size_i) as u32;

            before_tiles
                .entry(coord)
                .or_insert_with(|| layer.tiles.get(&coord).cloned());

            if let Some(tile) = layer.tiles.get_mut(&coord) {
                tile.set_pixel(lx, ly, [0, 0, 0, 0]);
                let rect = DirtyRect::from_pixel(lx, ly);
                layer.tiles.mark_dirty(coord, rect);
                touched_rects
                    .entry(coord)
                    .and_modify(|existing| *existing = existing.union(rect))
                    .or_insert(rect);
            }
        }

        for coord in touched_rects.keys().copied().collect::<Vec<_>>() {
            layer.tiles.prune_if_empty(coord);
        }

        let pivot_x = tight_min_x as f32 + width as f32 * 0.5;
        let pivot_y = tight_min_y as f32 + height as f32 * 0.5;

        Some(Self {
            layer_index,
            origin_x: tight_min_x,
            origin_y: tight_min_y,
            width,
            height,
            pivot_x,
            pivot_y,
            rgba,
            transform: TransformParams::default(),
            before_tiles,
            touched_rects,
        })
    }

    pub fn info(&self) -> FloatingSelectionInfo {
        FloatingSelectionInfo {
            origin_x: self.origin_x,
            origin_y: self.origin_y,
            width: self.width,
            height: self.height,
            pivot_x: self.pivot_x,
            pivot_y: self.pivot_y,
            transform: self.transform,
        }
    }

    pub fn set_transform(&mut self, params: TransformParams) {
        self.transform = params.sanitized();
    }

    pub fn as_ptr(&self) -> *const u8 {
        self.rgba.as_ptr()
    }

    pub fn byte_len(&self) -> usize {
        self.rgba.len()
    }

    pub fn forward_transform(&self, wx: f32, wy: f32) -> (f32, f32) {
        let t = self.transform;
        let dx = wx - self.pivot_x;
        let dy = wy - self.pivot_y;
        let mut sx = dx * t.scale_x;
        let mut sy = dy * t.scale_y;
        if t.flip_x {
            sx = -sx;
        }
        if t.flip_y {
            sy = -sy;
        }
        let (sin_r, cos_r) = t.rotation_rad.sin_cos();
        let rx = sx * cos_r - sy * sin_r;
        let ry = sx * sin_r + sy * cos_r;
        (self.pivot_x + t.tx + rx, self.pivot_y + t.ty + ry)
    }

    pub fn inverse_transform(&self, wx: f32, wy: f32) -> (f32, f32) {
        let t = self.transform;
        let dx = wx - (self.pivot_x + t.tx);
        let dy = wy - (self.pivot_y + t.ty);
        let (sin_r, cos_r) = t.rotation_rad.sin_cos();
        let mut fx = dx * cos_r + dy * sin_r;
        let mut fy = -dx * sin_r + dy * cos_r;
        if t.flip_x {
            fx = -fx;
        }
        if t.flip_y {
            fy = -fy;
        }
        (self.pivot_x + fx / t.scale_x, self.pivot_y + fy / t.scale_y)
    }

    fn sample_bilinear(&self, u: f32, v: f32) -> [f32; 4] {
        let w = self.width as i32;
        let h = self.height as i32;
        if u < -0.5 || v < -0.5 || u > (w as f32 - 0.5) || v > (h as f32 - 0.5) {
            return [0.0; 4];
        }

        let x0 = u.floor() as i32;
        let y0 = v.floor() as i32;
        let fx = u - x0 as f32;
        let fy = v - y0 as f32;

        let fetch = |x: i32, y: i32| -> [f32; 4] {
            if x < 0 || y < 0 || x >= w || y >= h {
                return [0.0; 4];
            }
            let idx = ((y as usize) * (self.width as usize) + (x as usize)) * 4;
            [
                self.rgba[idx] as f32 / 255.0,
                self.rgba[idx + 1] as f32 / 255.0,
                self.rgba[idx + 2] as f32 / 255.0,
                self.rgba[idx + 3] as f32 / 255.0,
            ]
        };

        let p00 = fetch(x0, y0);
        let p10 = fetch(x0 + 1, y0);
        let p01 = fetch(x0, y0 + 1);
        let p11 = fetch(x0 + 1, y0 + 1);

        let w00 = (1.0 - fx) * (1.0 - fy);
        let w10 = fx * (1.0 - fy);
        let w01 = (1.0 - fx) * fy;
        let w11 = fx * fy;

        [
            p00[0] * w00 + p10[0] * w10 + p01[0] * w01 + p11[0] * w11,
            p00[1] * w00 + p10[1] * w10 + p01[1] * w01 + p11[1] * w11,
            p00[2] * w00 + p10[2] * w10 + p01[2] * w01 + p11[2] * w11,
            p00[3] * w00 + p10[3] * w10 + p01[3] * w01 + p11[3] * w11,
        ]
    }

    /// Commits the transformed floating selection using bilinear resampling
    /// as a single atomic Undo/Redo entry.
    pub fn commit(mut self, doc: &mut Document, history: &mut HistoryStack) -> bool {
        let Some(layer) = doc.layers.get_mut(self.layer_index) else {
            return false;
        };
        let LayerKind::Raster { alpha_lock } = layer.kind;

        let x0 = self.origin_x as f32;
        let y0 = self.origin_y as f32;
        let x1 = x0 + self.width as f32;
        let y1 = y0 + self.height as f32;
        let corners = [
            self.forward_transform(x0, y0),
            self.forward_transform(x1, y0),
            self.forward_transform(x1, y1),
            self.forward_transform(x0, y1),
        ];

        let mut min_x = f32::INFINITY;
        let mut min_y = f32::INFINITY;
        let mut max_x = f32::NEG_INFINITY;
        let mut max_y = f32::NEG_INFINITY;
        for (cx, cy) in corners {
            min_x = min_x.min(cx);
            min_y = min_y.min(cy);
            max_x = max_x.max(cx);
            max_y = max_y.max(cy);
        }

        let dst_min_x = min_x.floor() as i32 - 1;
        let dst_max_x = max_x.ceil() as i32 + 1;
        let dst_min_y = min_y.floor() as i32 - 1;
        let dst_max_y = max_y.ceil() as i32 + 1;

        let tile_size_i = TILE_SIZE as i32;
        let min_tx = dst_min_x.div_euclid(tile_size_i);
        let max_tx = dst_max_x.div_euclid(tile_size_i);
        let min_ty = dst_min_y.div_euclid(tile_size_i);
        let max_ty = dst_max_y.div_euclid(tile_size_i);

        for ty in min_ty..=max_ty {
            let origin_y = ty * tile_size_i;
            let local_min_y = (dst_min_y - origin_y).clamp(0, tile_size_i - 1) as u32;
            let local_max_y = (dst_max_y - origin_y).clamp(0, tile_size_i - 1) as u32;

            for tx in min_tx..=max_tx {
                let coord = TileCoord::new(tx, ty);
                if alpha_lock && layer.tiles.get(&coord).is_none() {
                    continue;
                }
                let origin_x = tx * tile_size_i;
                let local_min_x = (dst_min_x - origin_x).clamp(0, tile_size_i - 1) as u32;
                let local_max_x = (dst_max_x - origin_x).clamp(0, tile_size_i - 1) as u32;

                let mut mutated = false;
                let mut dirt_min_x = u32::MAX;
                let mut dirt_min_y = u32::MAX;
                let mut dirt_max_x = 0u32;
                let mut dirt_max_y = 0u32;

                for ly in local_min_y..=local_max_y {
                    let wy = (origin_y + ly as i32) as f32 + 0.5;
                    for lx in local_min_x..=local_max_x {
                        let wx = (origin_x + lx as i32) as f32 + 0.5;
                        let (src_wx, src_wy) = self.inverse_transform(wx, wy);
                        let u = src_wx - self.origin_x as f32 - 0.5;
                        let v = src_wy - self.origin_y as f32 - 0.5;

                        let src = self.sample_bilinear(u, v);
                        if src[3] <= 0.001 {
                            continue;
                        }

                        if !self.before_tiles.contains_key(&coord) {
                            self.before_tiles
                                .insert(coord, layer.tiles.get(&coord).cloned());
                        }
                        let tile = layer.tiles.get_or_insert_mut(coord);
                        let slice = tile.as_mut_slice();
                        let idx = ((ly as usize) * TILE_SIZE + (lx as usize)) * 4;

                        let dst_r = slice[idx] as f32 / 255.0;
                        let dst_g = slice[idx + 1] as f32 / 255.0;
                        let dst_b = slice[idx + 2] as f32 / 255.0;
                        let dst_a = slice[idx + 3] as f32 / 255.0;

                        let (out_r, out_g, out_b, out_a) = if alpha_lock {
                            if dst_a <= 0.0 {
                                continue;
                            }
                            let inv = 1.0 - src[3];
                            (
                                src[0] * dst_a + dst_r * inv,
                                src[1] * dst_a + dst_g * inv,
                                src[2] * dst_a + dst_b * inv,
                                dst_a,
                            )
                        } else {
                            let inv = 1.0 - src[3];
                            (
                                src[0] + dst_r * inv,
                                src[1] + dst_g * inv,
                                src[2] + dst_b * inv,
                                src[3] + dst_a * inv,
                            )
                        };

                        let nr = (out_r.clamp(0.0, 1.0) * 255.0).round() as u8;
                        let ng = (out_g.clamp(0.0, 1.0) * 255.0).round() as u8;
                        let nb = (out_b.clamp(0.0, 1.0) * 255.0).round() as u8;
                        let na = (out_a.clamp(0.0, 1.0) * 255.0).round() as u8;

                        if slice[idx] != nr
                            || slice[idx + 1] != ng
                            || slice[idx + 2] != nb
                            || slice[idx + 3] != na
                        {
                            slice[idx] = nr;
                            slice[idx + 1] = ng;
                            slice[idx + 2] = nb;
                            slice[idx + 3] = na;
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
                    self.touched_rects
                        .entry(coord)
                        .and_modify(|existing| *existing = existing.union(rect))
                        .or_insert(rect);
                }
            }
        }

        let mut coords: Vec<TileCoord> = self.touched_rects.keys().copied().collect();
        coords.sort();

        let mut patches = Vec::with_capacity(coords.len());
        for coord in coords {
            let rect = self.touched_rects[&coord];
            layer.tiles.prune_if_empty(coord);

            let before_tile = self.before_tiles.get(&coord).and_then(|t| t.as_ref());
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

        history.push(HistoryEntry::new("Transformar selección", patches));
        true
    }

    /// Cancels the floating transformation and restores the layer exactly as before extraction.
    pub fn cancel(self, doc: &mut Document) {
        let Some(layer) = doc.layers.get_mut(self.layer_index) else {
            return;
        };
        for (coord, before) in self.before_tiles {
            match before {
                Some(tile) => layer.tiles.insert_tile(coord, tile),
                None => {
                    layer.tiles.remove_tile(coord);
                }
            }
        }
    }
}
