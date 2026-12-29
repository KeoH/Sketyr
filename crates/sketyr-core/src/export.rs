use std::io::Cursor;

use serde::{Deserialize, Serialize};

use crate::compositor::{apply_blue_pencil_tint, composite_region, resolve_clip_base_index};
use crate::document::Document;
use crate::tiles::{Tile, TILE_SIZE};

pub const MAX_EXPORT_DIM: u32 = 8192;
pub const MIN_FRAME_DIM: u32 = 16;

/// Named export frame placed anywhere on the infinite canvas (PRD RF-14).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportFrame {
    pub id: String,
    pub name: String,
    pub preset: String,
    pub x: f32,
    pub y: f32,
    pub width: u32,
    pub height: u32,
}

impl ExportFrame {
    pub fn sanitized(mut self) -> Self {
        if !self.x.is_finite() {
            self.x = 0.0;
        }
        if !self.y.is_finite() {
            self.y = 0.0;
        }
        self.width = self.width.clamp(MIN_FRAME_DIM, MAX_EXPORT_DIM);
        self.height = self.height.clamp(MIN_FRAME_DIM, MAX_EXPORT_DIM);
        if self.name.trim().is_empty() {
            self.name = "marco".to_string();
        }
        self
    }
}

/// World-space bounding box enclosing non-transparent content.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ContentBounds {
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
}

/// Converts premultiplied RGBA8 bytes to straight-alpha RGBA8 bytes for PNG compatibility.
pub fn premul_to_straight_rgba(premul: &[u8]) -> Vec<u8> {
    let mut out = vec![0u8; premul.len()];
    for (src, dst) in premul.chunks_exact(4).zip(out.chunks_exact_mut(4)) {
        let a = src[3];
        if a == 0 {
            dst.copy_from_slice(&[0, 0, 0, 0]);
        } else if a == 255 {
            dst.copy_from_slice(src);
        } else {
            let af = a as f32 / 255.0;
            dst[0] = ((src[0] as f32 / 255.0 / af).clamp(0.0, 1.0) * 255.0).round() as u8;
            dst[1] = ((src[1] as f32 / 255.0 / af).clamp(0.0, 1.0) * 255.0).round() as u8;
            dst[2] = ((src[2] as f32 / 255.0 / af).clamp(0.0, 1.0) * 255.0).round() as u8;
            dst[3] = a;
        }
    }
    out
}

/// Converts straight-alpha RGBA8 bytes to premultiplied RGBA8 bytes for internal storage.
pub fn straight_to_premul_rgba(straight: &[u8]) -> Vec<u8> {
    let mut out = vec![0u8; straight.len()];
    for (src, dst) in straight.chunks_exact(4).zip(out.chunks_exact_mut(4)) {
        let a = src[3];
        if a == 0 {
            dst.copy_from_slice(&[0, 0, 0, 0]);
        } else if a == 255 {
            dst.copy_from_slice(src);
        } else {
            let af = a as f32 / 255.0;
            dst[0] = ((src[0] as f32 / 255.0 * af).clamp(0.0, 1.0) * 255.0).round() as u8;
            dst[1] = ((src[1] as f32 / 255.0 * af).clamp(0.0, 1.0) * 255.0).round() as u8;
            dst[2] = ((src[2] as f32 / 255.0 * af).clamp(0.0, 1.0) * 255.0).round() as u8;
            dst[3] = a;
        }
    }
    out
}

/// Encodes straight-alpha RGBA8 pixels into a lossless PNG byte buffer.
pub fn encode_rgba_png(straight_rgba: &[u8], width: u32, height: u32) -> Result<Vec<u8>, String> {
    let expected = (width as usize)
        .checked_mul(height as usize)
        .and_then(|n| n.checked_mul(4))
        .ok_or_else(|| "Dimensiones de PNG inválidas".to_string())?;
    if straight_rgba.len() != expected {
        return Err(format!(
            "Buffer RGBA inválido: {} bytes (esperado {expected})",
            straight_rgba.len()
        ));
    }

    let mut out = Vec::new();
    {
        let mut encoder = png::Encoder::new(&mut out, width, height);
        encoder.set_color(png::ColorType::Rgba);
        encoder.set_depth(png::BitDepth::Eight);
        encoder.set_compression(png::Compression::Fast);
        let mut writer = encoder
            .write_header()
            .map_err(|e| format!("Error al escribir cabecera PNG: {e}"))?;
        writer
            .write_image_data(straight_rgba)
            .map_err(|e| format!("Error al codificar datos PNG: {e}"))?;
    }
    Ok(out)
}

/// Decodes a PNG byte buffer into straight-alpha RGBA8 pixels, guarding maximum pixel count.
pub fn decode_png_rgba(png_bytes: &[u8], max_pixels: usize) -> Result<(u32, u32, Vec<u8>), String> {
    let mut decoder = png::Decoder::new(Cursor::new(png_bytes));
    decoder.set_transformations(png::Transformations::normalize_to_color8());
    let mut reader = decoder
        .read_info()
        .map_err(|e| format!("PNG inválido: {e}"))?;
    let info = reader.info();
    let width = info.width;
    let height = info.height;
    let pixel_count = (width as usize)
        .checked_mul(height as usize)
        .ok_or_else(|| "Dimensiones PNG desbordadas".to_string())?;
    if pixel_count == 0 || pixel_count > max_pixels {
        return Err(format!("PNG fuera de límites: {width}×{height}"));
    }

    let mut buf = vec![0u8; reader.output_buffer_size()];
    let out_info = reader
        .next_frame(&mut buf)
        .map_err(|e| format!("Error al decodificar PNG: {e}"))?;
    let data = &buf[..out_info.buffer_size()];

    let rgba = match out_info.color_type {
        png::ColorType::Rgba => data.to_vec(),
        png::ColorType::Rgb => {
            let mut out = Vec::with_capacity(pixel_count * 4);
            for rgb in data.chunks_exact(3) {
                out.extend_from_slice(&[rgb[0], rgb[1], rgb[2], 255]);
            }
            out
        }
        png::ColorType::GrayscaleAlpha => {
            let mut out = Vec::with_capacity(pixel_count * 4);
            for ga in data.chunks_exact(2) {
                out.extend_from_slice(&[ga[0], ga[0], ga[0], ga[1]]);
            }
            out
        }
        png::ColorType::Grayscale => {
            let mut out = Vec::with_capacity(pixel_count * 4);
            for &g in data {
                out.extend_from_slice(&[g, g, g, 255]);
            }
            out
        }
        other => return Err(format!("Formato de color PNG no soportado: {other:?}")),
    };

    Ok((width, height, rgba))
}

/// Encodes a `512×512` premultiplied tile into straight-alpha PNG bytes.
pub fn encode_tile_png(tile: &Tile) -> Result<Vec<u8>, String> {
    let straight = premul_to_straight_rgba(tile.as_slice());
    encode_rgba_png(&straight, TILE_SIZE as u32, TILE_SIZE as u32)
}

/// Decodes a `512×512` straight-alpha PNG into a premultiplied `Tile`.
pub fn decode_tile_png(png_bytes: &[u8]) -> Result<Tile, String> {
    let max_pixels = TILE_SIZE * TILE_SIZE;
    let (w, h, straight) = decode_png_rgba(png_bytes, max_pixels)?;
    if w as usize != TILE_SIZE || h as usize != TILE_SIZE {
        return Err(format!(
            "Tile PNG inválido: {w}×{h} (esperado {TILE_SIZE}×{TILE_SIZE})"
        ));
    }
    let premul = straight_to_premul_rgba(&straight);
    let mut tile = Tile::new_empty();
    tile.as_mut_slice().copy_from_slice(&premul);
    Ok(tile)
}

/// Computes the tight world-space bounding box of all visible non-transparent pixels.
pub fn document_content_bounds(doc: &Document, padding: i32) -> Option<ContentBounds> {
    let mut min_x = i32::MAX;
    let mut min_y = i32::MAX;
    let mut max_x = i32::MIN;
    let mut max_y = i32::MIN;
    let size_i = TILE_SIZE as i32;

    for layer in &doc.layers {
        if !layer.visible || layer.opacity <= 0.0 {
            continue;
        }
        for coord in layer.tiles.coords() {
            let Some(tile) = layer.tiles.get(&coord) else {
                continue;
            };
            let ox = coord.tx * size_i;
            let oy = coord.ty * size_i;
            let data = tile.as_slice();
            for ly in 0..TILE_SIZE {
                let row_base = ly * TILE_SIZE * 4;
                for lx in 0..TILE_SIZE {
                    if data[row_base + lx * 4 + 3] > 0 {
                        let wx = ox + lx as i32;
                        let wy = oy + ly as i32;
                        min_x = min_x.min(wx);
                        min_y = min_y.min(wy);
                        max_x = max_x.max(wx);
                        max_y = max_y.max(wy);
                    }
                }
            }
        }
    }

    if min_x > max_x || min_y > max_y {
        return None;
    }

    let pad = padding.max(0);
    let x = min_x - pad;
    let y = min_y - pad;
    let width = ((max_x - min_x + 1) + pad * 2).max(1) as u32;
    let height = ((max_y - min_y + 1) + pad * 2).max(1) as u32;
    Some(ContentBounds {
        x,
        y,
        width,
        height,
    })
}

/// Exports the composited visible layers within a world rectangle to PNG.
pub fn export_region_png(
    doc: &Document,
    x: i32,
    y: i32,
    width: u32,
    height: u32,
    include_paper: bool,
    apply_blue_pencil: bool,
) -> Result<Vec<u8>, String> {
    let w = width.clamp(1, MAX_EXPORT_DIM);
    let h = height.clamp(1, MAX_EXPORT_DIM);
    let premul = composite_region(doc, x, y, w, h, include_paper, apply_blue_pencil);
    let straight = premul_to_straight_rgba(&premul);
    encode_rgba_png(&straight, w, h)
}

/// Exports a single layer (honoring opacity, optional Blue Pencil tint, and Clipping Mask)
/// onto a transparent straight-alpha PNG — ideal for Animatron / Spritarium cutouts.
pub fn export_layer_png(
    doc: &Document,
    layer_idx: usize,
    x: i32,
    y: i32,
    width: u32,
    height: u32,
    apply_blue_pencil: bool,
) -> Result<Vec<u8>, String> {
    let Some(layer) = doc.layers.get(layer_idx) else {
        return Err("Índice de capa inválido".to_string());
    };
    let w = width.clamp(1, MAX_EXPORT_DIM);
    let h = height.clamp(1, MAX_EXPORT_DIM);
    let clip_base = resolve_clip_base_index(&doc.layers, layer_idx).map(|i| &doc.layers[i]);
    let opacity = layer.opacity.clamp(0.0, 1.0);

    let mut premul = vec![0u8; (w as usize) * (h as usize) * 4];
    for ry in 0..(h as usize) {
        let wy = y + ry as i32;
        for rx in 0..(w as usize) {
            let wx = x + rx as i32;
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
            let idx = (ry * (w as usize) + rx) * 4;
            premul[idx] = (src[0] * factor).clamp(0.0, 1.0).mul_add(255.0, 0.0).round() as u8;
            premul[idx + 1] = (src[1] * factor).clamp(0.0, 1.0).mul_add(255.0, 0.0).round() as u8;
            premul[idx + 2] = (src[2] * factor).clamp(0.0, 1.0).mul_add(255.0, 0.0).round() as u8;
            premul[idx + 3] = (src[3] * factor).clamp(0.0, 1.0).mul_add(255.0, 0.0).round() as u8;
        }
    }

    let straight = premul_to_straight_rgba(&premul);
    encode_rgba_png(&straight, w, h)
}

/// Generates a compact composite preview thumbnail (`<= max_dim` px) for `.sketyr` ZIPs.
pub fn generate_preview_png(doc: &Document, max_dim: u32) -> Option<Vec<u8>> {
    let bounds = document_content_bounds(doc, 16)?;
    let target_max = max_dim.clamp(32, 512);
    let src_w = bounds.width;
    let src_h = bounds.height;
    let full = composite_region(doc, bounds.x, bounds.y, src_w, src_h, true, true);
    let scale = (target_max as f32 / src_w.max(src_h) as f32).min(1.0);
    let dst_w = ((src_w as f32 * scale).round() as u32).max(1);
    let dst_h = ((src_h as f32 * scale).round() as u32).max(1);

    let mut down = vec![0u8; (dst_w as usize) * (dst_h as usize) * 4];
    for dy in 0..(dst_h as usize) {
        let sy = ((dy as f32 / dst_h as f32) * src_h as f32)
            .floor()
            .clamp(0.0, (src_h - 1) as f32) as usize;
        for dx in 0..(dst_w as usize) {
            let sx = ((dx as f32 / dst_w as f32) * src_w as f32)
                .floor()
                .clamp(0.0, (src_w - 1) as f32) as usize;
            let s_idx = (sy * (src_w as usize) + sx) * 4;
            let d_idx = (dy * (dst_w as usize) + dx) * 4;
            down[d_idx..d_idx + 4].copy_from_slice(&full[s_idx..s_idx + 4]);
        }
    }
    let straight = premul_to_straight_rgba(&down);
    encode_rgba_png(&straight, dst_w, dst_h).ok()
}
