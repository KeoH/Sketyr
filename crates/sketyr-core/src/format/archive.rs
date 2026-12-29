use std::io::{Cursor, Read, Write};

use thiserror::Error;
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipArchive, ZipWriter};

use crate::brush::BrushColor;
use crate::document::{Document, Layer, LayerKind, SCHEMA_VERSION};
use crate::export::{decode_tile_png, encode_tile_png, generate_preview_png};
use crate::references::ReferenceImage;
use crate::tiles::TileCoord;

use super::schema::{LayerDto, ProjectManifest, ProjectMetaDto, ReferenceDto, ReferencesDto};

const MAX_ARCHIVE_ENTRIES: usize = 4096;
const MAX_MANIFEST_BYTES: u64 = 16 * 1024 * 1024;
const MAX_ENTRY_BYTES: u64 = 32 * 1024 * 1024;
const MAX_TOTAL_UNCOMPRESSED: u64 = 256 * 1024 * 1024;

#[derive(Debug, Error)]
pub enum FormatError {
    #[error("Error de contenedor ZIP: {0}")]
    Zip(#[from] zip::result::ZipError),
    #[error("Error de E/S: {0}")]
    Io(#[from] std::io::Error),
    #[error("Error de JSON: {0}")]
    Json(#[from] serde_json::Error),
    #[error("Versión de esquema inválida: {0}")]
    InvalidSchemaVersion(String),
    #[error("Ruta insegura dentro de .sketyr: {0}")]
    UnsafePath(String),
    #[error("El archivo .sketyr excede los límites de seguridad: {0}")]
    ArchiveLimitExceeded(String),
    #[error("Tile o recurso inválido: {0}")]
    InvalidTile(String),
}

fn validate_entry_path(name: &str) -> Result<(), FormatError> {
    if name.is_empty()
        || name.starts_with('/')
        || name.contains('\\')
        || name.contains('\0')
        || name.split('/').any(|seg| seg == ".." || seg.is_empty())
    {
        return Err(FormatError::UnsafePath(name.to_string()));
    }
    Ok(())
}

fn mime_to_ext(mime: &str) -> &'static str {
    match mime {
        "image/jpeg" | "image/jpg" => "jpg",
        "image/webp" => "webp",
        _ => "png",
    }
}

fn read_entry_bounded<R: Read>(
    entry: &mut R,
    max_bytes: u64,
    total_read: &mut u64,
) -> Result<Vec<u8>, FormatError> {
    let mut buf = Vec::new();
    entry.take(max_bytes + 1).read_to_end(&mut buf)?;
    if buf.len() as u64 > max_bytes {
        return Err(FormatError::ArchiveLimitExceeded(format!(
            "entrada excede {max_bytes} bytes"
        )));
    }
    *total_read = total_read.saturating_add(buf.len() as u64);
    if *total_read > MAX_TOTAL_UNCOMPRESSED {
        return Err(FormatError::ArchiveLimitExceeded(
            "tamaño total descomprimido excede 256 MiB".to_string(),
        ));
    }
    Ok(buf)
}

/// Serializes a `Document` into a portable `.sketyr` ZIP byte buffer.
pub fn write_sketyr_bytes(doc: &Document) -> Result<Vec<u8>, FormatError> {
    let mut cursor = Cursor::new(Vec::new());
    let stored = SimpleFileOptions::default().compression_method(CompressionMethod::Stored);
    let deflated = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);

    let mut layer_dtos = Vec::with_capacity(doc.layers.len());
    let mut tile_entries: Vec<(String, Vec<u8>)> = Vec::new();

    for layer in &doc.layers {
        let LayerKind::Raster { alpha_lock } = layer.kind;
        let coords = layer.tiles.coords();
        let mut tile_names = Vec::with_capacity(coords.len());

        for coord in coords {
            let Some(tile) = layer.tiles.get(&coord) else {
                continue;
            };
            if tile.is_empty() {
                continue;
            }
            let key = format!("{}_{}", coord.tx, coord.ty);
            let path = format!("tiles/{}/{key}.png", layer.id);
            let png = encode_tile_png(tile).map_err(FormatError::InvalidTile)?;
            tile_entries.push((path, png));
            tile_names.push(key);
        }

        layer_dtos.push(LayerDto {
            id: layer.id.clone(),
            name: layer.name.clone(),
            kind: "raster".to_string(),
            alpha_lock,
            visible: layer.visible,
            locked: layer.locked,
            opacity: layer.opacity,
            blend_mode: layer.blend_mode,
            clipping_mask: layer.clipping_mask,
            blue_pencil_tint: layer.blue_pencil_tint.clone(),
            tiles: tile_names,
        });
    }

    let mut ref_dtos = Vec::with_capacity(doc.references.items.len());
    let mut ref_entries: Vec<(String, Vec<u8>)> = Vec::new();
    for item in &doc.references.items {
        let ext = mime_to_ext(&item.mime);
        let file = format!("references/{}.{ext}", item.id);
        if let Some(bytes) = doc.reference_blobs.get(&item.id) {
            ref_entries.push((file.clone(), bytes.clone()));
        }
        ref_dtos.push(ReferenceDto {
            id: item.id.clone(),
            file,
            label: item.label.clone(),
            mime: item.mime.clone(),
            width: item.width,
            height: item.height,
            x: item.x,
            y: item.y,
            scale: item.scale,
            rotation_rad: item.rotation_rad,
            flip_x: item.flip_x,
            opacity: item.opacity,
            locked: item.locked,
            visible: item.visible,
        });
    }

    let manifest = ProjectManifest {
        schema_version: SCHEMA_VERSION,
        app: ProjectManifest::app_meta(),
        project: ProjectMetaDto {
            name: doc.name.clone(),
        },
        camera: doc.camera,
        paper: doc.paper.clone(),
        symmetry: doc.symmetry.clone(),
        guides: doc.guides.clone(),
        layers: layer_dtos,
        active_layer_index: doc.active_layer_index,
        references: ReferencesDto {
            visible: doc.references.visible,
            above_layers: doc.references.above_layers,
            items: ref_dtos,
        },
        export_frames: doc.export_frames.clone(),
        brush_preset_overrides: doc.brush_presets.clone(),
        active_preset_id: doc.active_preset_id.clone(),
        brush_color_hex: doc.brush_color.to_hex(),
    };

    {
        let mut zip = ZipWriter::new(&mut cursor);

        let manifest_json = serde_json::to_vec_pretty(&manifest)?;
        zip.start_file("project.json", deflated)?;
        zip.write_all(&manifest_json)?;

        if let Some(preview) = generate_preview_png(doc, 512) {
            zip.start_file("preview.png", stored)?;
            zip.write_all(&preview)?;
        }

        // PNGs are already zlib-compressed, so store them without double-deflating.
        for (path, png) in tile_entries {
            zip.start_file(path, stored)?;
            zip.write_all(&png)?;
        }

        for (path, blob) in ref_entries {
            zip.start_file(path, stored)?;
            zip.write_all(&blob)?;
        }

        zip.finish()?;
    }

    Ok(cursor.into_inner())
}

/// Parses and validates a `.sketyr` ZIP archive back into a `Document`.
pub fn read_sketyr_bytes(bytes: &[u8]) -> Result<Document, FormatError> {
    let mut archive = ZipArchive::new(Cursor::new(bytes))?;
    if archive.len() > MAX_ARCHIVE_ENTRIES {
        return Err(FormatError::ArchiveLimitExceeded(
            "demasiadas entradas en el archivo ZIP".to_string(),
        ));
    }

    // Security pass: validate every single entry path before reading content.
    for i in 0..archive.len() {
        let name = archive.by_index(i)?.name().to_string();
        validate_entry_path(&name)?;
    }

    let mut total_read: u64 = 0;

    let manifest_bytes = {
        let mut entry = archive.by_name("project.json")?;
        read_entry_bounded(&mut entry, MAX_MANIFEST_BYTES, &mut total_read)?
    };
    let manifest: ProjectManifest = serde_json::from_slice(&manifest_bytes)?;
    manifest
        .validate()
        .map_err(FormatError::InvalidSchemaVersion)?;

    let mut doc = Document::new(manifest.project.name);
    doc.camera = manifest.camera;
    doc.paper = manifest.paper;
    doc.symmetry = manifest.symmetry;
    doc.symmetry.sanitized();
    doc.guides = manifest.guides;
    doc.export_frames = manifest
        .export_frames
        .into_iter()
        .map(|f| f.sanitized())
        .collect();

    if !manifest.brush_preset_overrides.is_empty() {
        doc.brush_presets = manifest
            .brush_preset_overrides
            .into_iter()
            .map(|p| p.sanitized())
            .collect();
    }
    if !manifest.active_preset_id.is_empty()
        && doc
            .brush_presets
            .iter()
            .any(|p| p.id == manifest.active_preset_id)
    {
        doc.active_preset_id = manifest.active_preset_id;
    }
    if let Some(color) = BrushColor::from_hex(&manifest.brush_color_hex) {
        doc.brush_color = color;
    }

    // Reconstruct layers and decode tiles.
    let mut loaded_layers = Vec::with_capacity(manifest.layers.len().max(1));
    for (idx, l_dto) in manifest.layers.into_iter().enumerate() {
        let (uid, _) = if idx == 0 {
            (1, String::new())
        } else {
            doc.alloc_layer_identity()
        };
        let mut layer = Layer::new_raster_with_uid(uid, l_dto.id.clone(), l_dto.name);
        layer.kind = LayerKind::Raster {
            alpha_lock: l_dto.alpha_lock,
        };
        layer.visible = l_dto.visible;
        layer.locked = l_dto.locked;
        layer.opacity = l_dto.opacity.clamp(0.0, 1.0);
        layer.blend_mode = l_dto.blend_mode;
        layer.clipping_mask = idx > 0 && l_dto.clipping_mask;
        layer.blue_pencil_tint = l_dto.blue_pencil_tint;

        for tile_key in l_dto.tiles {
            let mut parts = tile_key.split('_');
            let (Some(tx_s), Some(ty_s)) = (parts.next(), parts.next()) else {
                return Err(FormatError::InvalidTile(format!(
                    "coordenada de tile inválida: {tile_key}"
                )));
            };
            let tx: i32 = tx_s
                .parse()
                .map_err(|_| FormatError::InvalidTile(tile_key.clone()))?;
            let ty: i32 = ty_s
                .parse()
                .map_err(|_| FormatError::InvalidTile(tile_key.clone()))?;
            let path = format!("tiles/{}/{tile_key}.png", l_dto.id);
            validate_entry_path(&path)?;
            let png_bytes = {
                let mut entry = archive.by_name(&path)?;
                read_entry_bounded(&mut entry, MAX_ENTRY_BYTES, &mut total_read)?
            };
            let tile = decode_tile_png(&png_bytes).map_err(FormatError::InvalidTile)?;
            layer.tiles.insert_tile(TileCoord::new(tx, ty), tile);
        }

        loaded_layers.push(layer);
    }

    if !loaded_layers.is_empty() {
        doc.layers = loaded_layers;
        doc.active_layer_index = manifest
            .active_layer_index
            .min(doc.layers.len().saturating_sub(1));
    }

    // Reconstruct floating references + embedded binary blobs.
    doc.references.visible = manifest.references.visible;
    doc.references.above_layers = manifest.references.above_layers;
    doc.references.items.clear();
    doc.reference_blobs.clear();

    for r_dto in manifest.references.items {
        validate_entry_path(&r_dto.file)?;
        if let Ok(mut entry) = archive.by_name(&r_dto.file) {
            let blob = read_entry_bounded(&mut entry, MAX_ENTRY_BYTES, &mut total_read)?;
            doc.reference_blobs.insert(r_dto.id.clone(), blob);
        }
        doc.references.items.push(ReferenceImage {
            id: r_dto.id,
            label: r_dto.label,
            mime: r_dto.mime,
            width: r_dto.width.max(1),
            height: r_dto.height.max(1),
            x: r_dto.x,
            y: r_dto.y,
            scale: r_dto.scale.clamp(0.05, 16.0),
            rotation_rad: r_dto.rotation_rad,
            flip_x: r_dto.flip_x,
            opacity: r_dto.opacity.clamp(0.05, 1.0),
            locked: r_dto.locked,
            visible: r_dto.visible,
        });
    }

    doc.mark_all_tiles_dirty();
    Ok(doc)
}
