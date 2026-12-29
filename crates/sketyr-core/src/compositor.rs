use std::collections::HashSet;

use crate::document::{BlendMode, BluePencilTint, Document, Layer};
use crate::history::{extract_tile_rect, TilePatch};
use crate::tiles::{DirtyRect, Tile, TileCoord, TILE_SIZE};

/// Parses a `#RRGGBB` hex string into normalized linear-ish `[r, g, b]` floats in `[0, 1]`.
pub fn parse_hex_rgb_f32(hex: &str) -> [f32; 3] {
    let trimmed = hex.trim().trim_start_matches('#');
    if trimmed.len() >= 6 {
        let r = u8::from_str_radix(&trimmed[0..2], 16).unwrap_or(0x2f);
        let g = u8::from_str_radix(&trimmed[2..4], 16).unwrap_or(0x7d);
        let b = u8::from_str_radix(&trimmed[4..6], 16).unwrap_or(0xe1);
        [r as f32 / 255.0, g as f32 / 255.0, b as f32 / 255.0]
    } else {
        [0x2f as f32 / 255.0, 0x7d as f32 / 255.0, 0xe1 as f32 / 255.0]
    }
}

/// Applies non-destructive Blue Pencil tinting to a premultiplied RGBA8 float pixel.
/// Matches the WebGL2 composite shader 1:1.
pub fn apply_blue_pencil_tint(px_pm: [f32; 4], tint: &BluePencilTint) -> [f32; 4] {
    if !tint.enabled || tint.strength <= 0.001 || px_pm[3] <= 0.0001 {
        return px_pm;
    }
    let a = px_pm[3];
    let r = (px_pm[0] / a).clamp(0.0, 1.0);
    let g = (px_pm[1] / a).clamp(0.0, 1.0);
    let b = (px_pm[2] / a).clamp(0.0, 1.0);

    let luma = (0.299 * r + 0.587 * g + 0.114 * b).clamp(0.0, 1.0);
    let tint_rgb = parse_hex_rgb_f32(&tint.color);
    let lift = luma * 0.55;
    let tr = tint_rgb[0] + (1.0 - tint_rgb[0]) * lift;
    let tg = tint_rgb[1] + (1.0 - tint_rgb[1]) * lift;
    let tb = tint_rgb[2] + (1.0 - tint_rgb[2]) * lift;

    let s = tint.strength.clamp(0.0, 1.0);
    let out_r = r + (tr - r) * s;
    let out_g = g + (tg - g) * s;
    let out_b = b + (tb - b) * s;

    [out_r * a, out_g * a, out_b * a, a]
}

/// Separable W3C blend mode function for straight channel values `b` (backdrop) and `s` (source).
#[inline]
pub fn blend_channel(mode: BlendMode, b: f32, s: f32) -> f32 {
    match mode {
        BlendMode::Normal => s,
        BlendMode::Multiply => b * s,
        BlendMode::Screen => b + s - b * s,
        BlendMode::Overlay => {
            if b < 0.5 {
                2.0 * b * s
            } else {
                1.0 - 2.0 * (1.0 - b) * (1.0 - s)
            }
        }
    }
}

/// Exact W3C premultiplied RGBA compositing with separable blend modes.
#[inline]
pub fn composite_pixel(dst_pm: [f32; 4], src_pm: [f32; 4], mode: BlendMode) -> [f32; 4] {
    let sa = src_pm[3].clamp(0.0, 1.0);
    if sa <= 0.0 {
        return dst_pm;
    }
    let da = dst_pm[3].clamp(0.0, 1.0);
    let out_a = sa + da * (1.0 - sa);

    if matches!(mode, BlendMode::Normal) || da <= 0.0 {
        let inv = 1.0 - sa;
        return [
            src_pm[0] + dst_pm[0] * inv,
            src_pm[1] + dst_pm[1] * inv,
            src_pm[2] + dst_pm[2] * inv,
            out_a,
        ];
    }

    let br = (dst_pm[0] / da).clamp(0.0, 1.0);
    let bg = (dst_pm[1] / da).clamp(0.0, 1.0);
    let bb = (dst_pm[2] / da).clamp(0.0, 1.0);

    let sr = (src_pm[0] / sa).clamp(0.0, 1.0);
    let sg = (src_pm[1] / sa).clamp(0.0, 1.0);
    let sb = (src_pm[2] / sa).clamp(0.0, 1.0);

    let inv_da = 1.0 - da;
    let inv_sa = 1.0 - sa;
    let sada = sa * da;

    let out_r = inv_da * src_pm[0] + inv_sa * dst_pm[0] + sada * blend_channel(mode, br, sr);
    let out_g = inv_da * src_pm[1] + inv_sa * dst_pm[1] + sada * blend_channel(mode, bg, sg);
    let out_b = inv_da * src_pm[2] + inv_sa * dst_pm[2] + sada * blend_channel(mode, bb, sb);

    [out_r, out_g, out_b, out_a]
}

/// Finds the nearest non-clipped base layer below `index`.
pub fn resolve_clip_base_index(layers: &[Layer], index: usize) -> Option<usize> {
    if index == 0 || !layers.get(index)?.clipping_mask {
        return None;
    }
    let mut i = index;
    while i > 0 {
        i -= 1;
        if !layers[i].clipping_mask {
            return Some(i);
        }
    }
    None
}

/// Composites a rectangular world region of `doc` into a premultiplied RGBA8 buffer.
/// Used for CPU reference tests and Phase 4 PNG export.
pub fn composite_region(
    doc: &Document,
    min_x: i32,
    min_y: i32,
    width: u32,
    height: u32,
    include_paper: bool,
    apply_blue_pencil: bool,
) -> Vec<u8> {
    let w = width as usize;
    let h = height as usize;
    let mut buf = vec![[0.0f32; 4]; w * h];

    if include_paper {
        let [pr, pg, pb, pa] = doc.paper.color_rgba;
        for px in &mut buf {
            *px = [pr * pa, pg * pa, pb * pa, pa];
        }
    }

    for (idx, layer) in doc.layers.iter().enumerate() {
        if !layer.visible || layer.opacity <= 0.0 {
            continue;
        }
        let clip_base = resolve_clip_base_index(&doc.layers, idx).map(|bi| &doc.layers[bi]);
        if let Some(base) = clip_base {
            if !base.visible || base.opacity <= 0.0 {
                continue;
            }
        }

        let opacity = layer.opacity.clamp(0.0, 1.0);
        for ry in 0..h {
            let wy = min_y + ry as i32;
            for rx in 0..w {
                let wx = min_x + rx as i32;
                let raw = layer.tiles.get_pixel_world(wx, wy);
                if raw[3] == 0 {
                    continue;
                }
                let mut src = [
                    raw[0] as f32 / 255.0,
                    raw[1] as f32 / 255.0,
                    raw[2] as f32 / 255.0,
                    raw[3] as f32 / 255.0,
                ];
                if apply_blue_pencil {
                    src = apply_blue_pencil_tint(src, &layer.blue_pencil_tint);
                }

                let mut factor = opacity;
                if let Some(base) = clip_base {
                    let base_a = (base.tiles.get_pixel_world(wx, wy)[3] as f32 / 255.0)
                        * base.opacity.clamp(0.0, 1.0);
                    if base_a <= 0.0 {
                        continue;
                    }
                    factor *= base_a;
                }

                src = [
                    src[0] * factor,
                    src[1] * factor,
                    src[2] * factor,
                    src[3] * factor,
                ];
                let slot = ry * w + rx;
                buf[slot] = composite_pixel(buf[slot], src, layer.blend_mode);
            }
        }
    }

    let mut out = vec![0u8; w * h * 4];
    for (i, px) in buf.iter().enumerate() {
        let base = i * 4;
        out[base] = (px[0].clamp(0.0, 1.0) * 255.0).round() as u8;
        out[base + 1] = (px[1].clamp(0.0, 1.0) * 255.0).round() as u8;
        out[base + 2] = (px[2].clamp(0.0, 1.0) * 255.0).round() as u8;
        out[base + 3] = (px[3].clamp(0.0, 1.0) * 255.0).round() as u8;
    }
    out
}

/// Merges `upper` onto `lower` in-place, returning `TilePatch` entries describing
/// the exact changes made to `lower` for atomic Undo/Redo.
pub fn merge_layer_down_tiles(lower: &mut Layer, upper: &Layer) -> Vec<TilePatch> {
    if !upper.visible || upper.opacity <= 0.0 {
        return Vec::new();
    }

    let mut coords_set: HashSet<TileCoord> = HashSet::new();
    for c in upper.tiles.coords() {
        coords_set.insert(c);
    }
    let mut coords: Vec<TileCoord> = coords_set.into_iter().collect();
    coords.sort();

    let opacity = upper.opacity.clamp(0.0, 1.0);
    let full = DirtyRect::full();
    let mut patches = Vec::new();

    for coord in coords {
        let Some(upper_tile) = upper.tiles.get(&coord) else {
            continue;
        };
        if upper.clipping_mask && lower.tiles.get(&coord).is_none() {
            continue;
        }

        let before_tile = lower.tiles.get(&coord).cloned();
        let existed_before = before_tile.is_some();
        let mut merged = before_tile.clone().unwrap_or_else(Tile::new_empty);
        let up_slice = upper_tile.as_slice();
        let dst_slice = merged.as_mut_slice();
        let mut changed = false;

        for px_idx in 0..(TILE_SIZE * TILE_SIZE) {
            let i = px_idx * 4;
            let ua = up_slice[i + 3];
            if ua == 0 {
                continue;
            }
            let mut src = [
                up_slice[i] as f32 / 255.0,
                up_slice[i + 1] as f32 / 255.0,
                up_slice[i + 2] as f32 / 255.0,
                ua as f32 / 255.0,
            ];
            src = apply_blue_pencil_tint(src, &upper.blue_pencil_tint);

            let dst = [
                dst_slice[i] as f32 / 255.0,
                dst_slice[i + 1] as f32 / 255.0,
                dst_slice[i + 2] as f32 / 255.0,
                dst_slice[i + 3] as f32 / 255.0,
            ];

            let factor = if upper.clipping_mask {
                if dst[3] <= 0.0 {
                    continue;
                }
                opacity * dst[3]
            } else {
                opacity
            };
            src = [
                src[0] * factor,
                src[1] * factor,
                src[2] * factor,
                src[3] * factor,
            ];

            let out = composite_pixel(dst, src, upper.blend_mode);
            let nr = (out[0].clamp(0.0, 1.0) * 255.0).round() as u8;
            let ng = (out[1].clamp(0.0, 1.0) * 255.0).round() as u8;
            let nb = (out[2].clamp(0.0, 1.0) * 255.0).round() as u8;
            let na = (out[3].clamp(0.0, 1.0) * 255.0).round() as u8;

            if dst_slice[i] != nr
                || dst_slice[i + 1] != ng
                || dst_slice[i + 2] != nb
                || dst_slice[i + 3] != na
            {
                dst_slice[i] = nr;
                dst_slice[i + 1] = ng;
                dst_slice[i + 2] = nb;
                dst_slice[i + 3] = na;
                changed = true;
            }
        }

        if !changed {
            continue;
        }

        let before_rgba = before_tile
            .as_ref()
            .map(|t| extract_tile_rect(t, full))
            .unwrap_or_default();

        if merged.is_empty() {
            lower.tiles.remove_tile(coord);
            patches.push(TilePatch {
                layer_id: lower.id.clone(),
                coord,
                rect: full,
                existed_before,
                existed_after: false,
                before_rgba,
                after_rgba: Vec::new(),
            });
        } else {
            let after_rgba = extract_tile_rect(&merged, full);
            lower.tiles.insert_tile(coord, merged);
            patches.push(TilePatch {
                layer_id: lower.id.clone(),
                coord,
                rect: full,
                existed_before,
                existed_after: true,
                before_rgba,
                after_rgba,
            });
        }
    }

    patches
}
