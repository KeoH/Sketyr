use std::collections::HashMap;

use crate::brush::BrushColor;
use crate::document::{Document, LayerKind};
use crate::history::{extract_tile_rect, HistoryEntry, HistoryStack, TilePatch};
use crate::tiles::{DirtyRect, Tile, TileCoord, TILE_SIZE};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum LassoFillMode {
    Add,
    Subtract,
}

/// Computes sorted X intersections of horizontal scanline `y` with a closed polygon
/// using half-open edge testing (skips horizontal edges; supports even-odd fill).
pub fn scanline_intersections(polygon: &[(f32, f32)], y: f32, out: &mut Vec<f32>) {
    out.clear();
    let n = polygon.len();
    if n < 3 {
        return;
    }
    for i in 0..n {
        let (x0, y0) = polygon[i];
        let (x1, y1) = polygon[(i + 1) % n];
        if (y0 <= y && y1 > y) || (y1 <= y && y0 > y) {
            let t = (y - y0) / (y1 - y0);
            out.push(x0 + t * (x1 - x0));
        }
    }
    out.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
}

/// Returns `true` if point `(px, py)` lies inside `polygon` under the even-odd rule.
pub fn point_in_polygon(polygon: &[(f32, f32)], px: f32, py: f32) -> bool {
    let n = polygon.len();
    if n < 3 {
        return false;
    }
    let mut inside = false;
    for i in 0..n {
        let (x0, y0) = polygon[i];
        let (x1, y1) = polygon[(i + 1) % n];
        if (y0 <= py && y1 > py) || (y1 <= py && y0 > py) {
            let x_int = x0 + (py - y0) / (y1 - y0) * (x1 - x0);
            if px < x_int {
                inside = !inside;
            }
        }
    }
    inside
}

/// Fills or subtracts a closed freehand polygon across the active raster layer
/// using `2×2` supersampled even-odd scanlines. Respects active symmetry and `alpha_lock`.
pub fn apply_lasso_fill(
    doc: &mut Document,
    history: &mut HistoryStack,
    polygon: &[(f32, f32)],
    mode: LassoFillMode,
    color: BrushColor,
) -> bool {
    if polygon.len() < 3 {
        return false;
    }
    let layer_index = doc.active_layer_index;
    let Some(layer) = doc.layers.get(layer_index) else {
        return false;
    };
    if layer.locked || !layer.visible {
        return false;
    }
    let LayerKind::Raster { alpha_lock } = layer.kind;
    if matches!(mode, LassoFillMode::Subtract) && alpha_lock {
        return false;
    }

    let polygons = doc.symmetry.transform_polygon(polygon);
    let Some(layer) = doc.layers.get_mut(layer_index) else {
        return false;
    };

    let tile_size_i = TILE_SIZE as i32;
    let mut before_tiles: HashMap<TileCoord, Option<Tile>> = HashMap::new();
    let mut touched_rects: HashMap<TileCoord, DirtyRect> = HashMap::new();
    let mut intersections = Vec::with_capacity(64);
    let mut row_hits: Vec<u8> = vec![0u8; TILE_SIZE];

    let src_r = color.r as f32 / 255.0;
    let src_g = color.g as f32 / 255.0;
    let src_b = color.b as f32 / 255.0;
    let src_color_a = color.a as f32 / 255.0;

    for poly in &polygons {
        let mut min_x = f32::INFINITY;
        let mut min_y = f32::INFINITY;
        let mut max_x = f32::NEG_INFINITY;
        let mut max_y = f32::NEG_INFINITY;
        for &(px, py) in poly {
            if !px.is_finite() || !py.is_finite() {
                continue;
            }
            min_x = min_x.min(px);
            min_y = min_y.min(py);
            max_x = max_x.max(px);
            max_y = max_y.max(py);
        }
        if !min_x.is_finite() || !min_y.is_finite() {
            continue;
        }

        let min_wx = min_x.floor() as i32;
        let max_wx = max_x.ceil() as i32;
        let min_wy = min_y.floor() as i32;
        let max_wy = max_y.ceil() as i32;

        let min_tx = min_wx.div_euclid(tile_size_i);
        let max_tx = max_wx.div_euclid(tile_size_i);
        let min_ty = min_wy.div_euclid(tile_size_i);
        let max_ty = max_wy.div_euclid(tile_size_i);

        for ty in min_ty..=max_ty {
            let tile_origin_y = ty * tile_size_i;
            let local_min_y = (min_wy - tile_origin_y).clamp(0, tile_size_i - 1) as u32;
            let local_max_y = (max_wy - tile_origin_y).clamp(0, tile_size_i - 1) as u32;

            for tx in min_tx..=max_tx {
                let coord = TileCoord::new(tx, ty);
                if (matches!(mode, LassoFillMode::Subtract) || alpha_lock)
                    && layer.tiles.get(&coord).is_none()
                {
                    continue;
                }

                let tile_origin_x = tx * tile_size_i;
                let local_min_x = (min_wx - tile_origin_x).clamp(0, tile_size_i - 1) as u32;
                let local_max_x = (max_wx - tile_origin_x).clamp(0, tile_size_i - 1) as u32;
                if local_min_x > local_max_x || local_min_y > local_max_y {
                    continue;
                }

                let mut dirt_min_x = u32::MAX;
                let mut dirt_min_y = u32::MAX;
                let mut dirt_max_x = 0u32;
                let mut dirt_max_y = 0u32;
                let mut mutated = false;

                for ly in local_min_y..=local_max_y {
                    let row_start = local_min_x as usize;
                    let row_end = local_max_x as usize;
                    for slot in &mut row_hits[row_start..=row_end] {
                        *slot = 0;
                    }

                    // 2×2 supersampling inside each pixel cell for clean anti-aliased edges.
                    for &sy_off in &[0.25f32, 0.75f32] {
                        let sample_y = (tile_origin_y + ly as i32) as f32 + sy_off;
                        scanline_intersections(poly, sample_y, &mut intersections);

                        for pair in intersections.chunks_exact(2) {
                            let x_start = pair[0] - tile_origin_x as f32;
                            let x_end = pair[1] - tile_origin_x as f32;
                            if x_end < local_min_x as f32 || x_start > (local_max_x + 1) as f32 {
                                continue;
                            }

                            // Sample X at lx + 0.25 and lx + 0.75
                            let min_a = (x_start - 0.25).ceil().max(local_min_x as f32) as i32;
                            let max_a = (x_end - 0.25).floor().min(local_max_x as f32) as i32;
                            if min_a <= max_a {
                                for lx in min_a..=max_a {
                                    row_hits[lx as usize] += 1;
                                }
                            }

                            let min_b = (x_start - 0.75).ceil().max(local_min_x as f32) as i32;
                            let max_b = (x_end - 0.75).floor().min(local_max_x as f32) as i32;
                            if min_b <= max_b {
                                for lx in min_b..=max_b {
                                    row_hits[lx as usize] += 1;
                                }
                            }
                        }
                    }

                    for lx in local_min_x..=local_max_x {
                        let hits = row_hits[lx as usize];
                        if hits == 0 {
                            continue;
                        }
                        let coverage = (hits as f32) * 0.25;

                        if !before_tiles.contains_key(&coord) {
                            before_tiles.insert(coord, layer.tiles.get(&coord).cloned());
                        }
                        let tile = layer.tiles.get_or_insert_mut(coord);
                        let slice = tile.as_mut_slice();
                        let byte_idx = ((ly as usize) * TILE_SIZE + (lx as usize)) * 4;

                        let dst_r = slice[byte_idx] as f32 / 255.0;
                        let dst_g = slice[byte_idx + 1] as f32 / 255.0;
                        let dst_b = slice[byte_idx + 2] as f32 / 255.0;
                        let dst_a = slice[byte_idx + 3] as f32 / 255.0;

                        let (out_r, out_g, out_b, out_a) = match mode {
                            LassoFillMode::Subtract => {
                                if dst_a <= 0.0 {
                                    continue;
                                }
                                let keep = 1.0 - coverage;
                                (dst_r * keep, dst_g * keep, dst_b * keep, dst_a * keep)
                            }
                            LassoFillMode::Add => {
                                if alpha_lock {
                                    if dst_a <= 0.0 {
                                        continue;
                                    }
                                    let sa = (coverage * src_color_a).clamp(0.0, 1.0);
                                    let inv = 1.0 - sa;
                                    (
                                        src_r * sa * dst_a + dst_r * inv,
                                        src_g * sa * dst_a + dst_g * inv,
                                        src_b * sa * dst_a + dst_b * inv,
                                        dst_a,
                                    )
                                } else {
                                    let sa = (coverage * src_color_a).clamp(0.0, 1.0);
                                    let inv = 1.0 - sa;
                                    (
                                        src_r * sa + dst_r * inv,
                                        src_g * sa + dst_g * inv,
                                        src_b * sa + dst_b * inv,
                                        sa + dst_a * inv,
                                    )
                                }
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
                    touched_rects
                        .entry(coord)
                        .and_modify(|existing| *existing = existing.union(rect))
                        .or_insert(rect);
                }
            }
        }
    }

    if touched_rects.is_empty() {
        return false;
    }

    let mut coords: Vec<TileCoord> = touched_rects.keys().copied().collect();
    coords.sort();

    let mut patches = Vec::with_capacity(coords.len());
    for coord in coords {
        let rect = touched_rects[&coord];
        layer.tiles.prune_if_empty(coord);

        let before_tile = before_tiles.get(&coord).and_then(|t| t.as_ref());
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

    let label = match mode {
        LassoFillMode::Add => "Lasso Fill",
        LassoFillMode::Subtract => "Lasso Restar",
    };
    history.push(HistoryEntry::new(label, patches));
    true
}
