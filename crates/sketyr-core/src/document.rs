use std::collections::HashMap;

use serde::{Deserialize, Serialize};

use crate::brush::{builtin_presets, BrushColor, BrushPreset};
use crate::camera::Camera;
use crate::export::ExportFrame;
use crate::guides::GuidesConfig;
use crate::references::ReferencesConfig;
use crate::symmetry::SymmetryConfig;
use crate::tiles::{DirtyRect, SparseTileMap, TileRange};

pub const SCHEMA_VERSION: u32 = 1;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PaperConfig {
    pub color: String,
    pub color_rgba: [f32; 4],
    pub grain_enabled: bool,
    pub grain_intensity: f32,
    pub grid_enabled: bool,
    pub grid_spacing: f32,
}

impl Default for PaperConfig {
    fn default() -> Self {
        Self {
            color: "#e8e4da".to_string(),
            color_rgba: [0xe8 as f32 / 255.0, 0xe4 as f32 / 255.0, 0xda as f32 / 255.0, 1.0],
            grain_enabled: true,
            grain_intensity: 0.14,
            grid_enabled: true,
            grid_spacing: 64.0,
        }
    }
}

impl PaperConfig {
    pub fn set_preset(&mut self, hex: &str, r: f32, g: f32, b: f32) {
        self.color = hex.to_string();
        self.color_rgba = [r.clamp(0.0, 1.0), g.clamp(0.0, 1.0), b.clamp(0.0, 1.0), 1.0];
    }

    pub fn set_grain_intensity(&mut self, intensity: f32) {
        if intensity.is_finite() {
            self.grain_intensity = intensity.clamp(0.0, 1.0);
        }
    }

    pub fn set_grid_spacing(&mut self, spacing: f32) {
        if spacing.is_finite() {
            self.grid_spacing = spacing.clamp(8.0, 512.0);
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum BlendMode {
    Normal,
    Multiply,
    Screen,
    Overlay,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BluePencilTint {
    pub enabled: bool,
    pub color: String,
    pub strength: f32,
}

impl Default for BluePencilTint {
    fn default() -> Self {
        Self {
            enabled: false,
            color: "#2f7de1".to_string(),
            strength: 1.0,
        }
    }
}

/// Extensible layer content tag.
/// Phase 0–v1 uses `Raster`; `Vector` / `Hybrid` can be added in v2 without breaking schema.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum LayerKind {
    Raster { alpha_lock: bool },
}

#[derive(Debug, Clone)]
pub struct Layer {
    /// Stable runtime UID for GPU tile cache keys (immune to layer reorders/deletes).
    pub uid: u32,
    pub id: String,
    pub name: String,
    pub kind: LayerKind,
    pub visible: bool,
    pub locked: bool,
    pub opacity: f32,
    pub blend_mode: BlendMode,
    pub clipping_mask: bool,
    pub blue_pencil_tint: BluePencilTint,
    pub tiles: SparseTileMap,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LayerMeta {
    pub uid: u32,
    pub id: String,
    pub name: String,
    pub alpha_lock: bool,
    pub visible: bool,
    pub locked: bool,
    pub opacity: f32,
    pub blend_mode: BlendMode,
    pub clipping_mask: bool,
    pub blue_pencil_tint: BluePencilTint,
    pub tile_count: usize,
}

impl Layer {
    pub fn new_raster(id: impl Into<String>, name: impl Into<String>) -> Self {
        Self::new_raster_with_uid(1, id, name)
    }

    pub fn new_raster_with_uid(uid: u32, id: impl Into<String>, name: impl Into<String>) -> Self {
        Self {
            uid,
            id: id.into(),
            name: name.into(),
            kind: LayerKind::Raster { alpha_lock: false },
            visible: true,
            locked: false,
            opacity: 1.0,
            blend_mode: BlendMode::Normal,
            clipping_mask: false,
            blue_pencil_tint: BluePencilTint::default(),
            tiles: SparseTileMap::new(),
        }
    }

    pub fn meta(&self) -> LayerMeta {
        let LayerKind::Raster { alpha_lock } = self.kind;
        LayerMeta {
            uid: self.uid,
            id: self.id.clone(),
            name: self.name.clone(),
            alpha_lock,
            visible: self.visible,
            locked: self.locked,
            opacity: self.opacity,
            blend_mode: self.blend_mode,
            clipping_mask: self.clipping_mask,
            blue_pencil_tint: self.blue_pencil_tint.clone(),
            tile_count: self.tiles.tile_count(),
        }
    }
}

#[derive(Debug, Clone)]
pub struct Document {
    pub schema_version: u32,
    pub name: String,
    pub camera: Camera,
    pub paper: PaperConfig,
    pub symmetry: SymmetryConfig,
    pub guides: GuidesConfig,
    pub references: ReferencesConfig,
    pub reference_blobs: HashMap<String, Vec<u8>>,
    pub export_frames: Vec<ExportFrame>,
    pub layers: Vec<Layer>,
    pub active_layer_index: usize,
    pub brush_presets: Vec<BrushPreset>,
    pub active_preset_id: String,
    pub brush_color: BrushColor,
    next_layer_uid: u32,
    next_frame_id: u64,
}

impl Document {
    pub fn new(name: impl Into<String>) -> Self {
        let presets = builtin_presets();
        let active_preset_id = presets
            .first()
            .map(|p| p.id.clone())
            .unwrap_or_default();
        Self {
            schema_version: SCHEMA_VERSION,
            name: name.into(),
            camera: Camera::default(),
            paper: PaperConfig::default(),
            symmetry: SymmetryConfig::default(),
            guides: GuidesConfig::default(),
            references: ReferencesConfig::default(),
            reference_blobs: HashMap::new(),
            export_frames: Vec::new(),
            layers: vec![Layer::new_raster_with_uid(1, "lyr_sketch_1", "Boceto 1")],
            active_layer_index: 0,
            brush_presets: presets,
            active_preset_id,
            brush_color: BrushColor::default(),
            next_layer_uid: 2,
            next_frame_id: 1,
        }
    }

    pub fn add_export_frame(
        &mut self,
        name: &str,
        preset: &str,
        x: f32,
        y: f32,
        width: u32,
        height: u32,
    ) -> String {
        let id = format!("frm_{}", self.next_frame_id);
        self.next_frame_id = self.next_frame_id.wrapping_add(1);
        let clean_name = if name.trim().is_empty() {
            format!("marco-{}", self.export_frames.len() + 1)
        } else {
            name.trim().to_string()
        };
        self.export_frames.push(
            ExportFrame {
                id: id.clone(),
                name: clean_name,
                preset: preset.to_string(),
                x,
                y,
                width,
                height,
            }
            .sanitized(),
        );
        id
    }

    pub fn update_export_frame(
        &mut self,
        id: &str,
        name: &str,
        x: f32,
        y: f32,
        width: u32,
        height: u32,
    ) -> bool {
        let Some(frame) = self.export_frames.iter_mut().find(|f| f.id == id) else {
            return false;
        };
        if !name.trim().is_empty() {
            frame.name = name.trim().to_string();
        }
        if x.is_finite() {
            frame.x = x;
        }
        if y.is_finite() {
            frame.y = y;
        }
        frame.width = width.clamp(16, 8192);
        frame.height = height.clamp(16, 8192);
        true
    }

    pub fn remove_export_frame(&mut self, id: &str) -> bool {
        let before = self.export_frames.len();
        self.export_frames.retain(|f| f.id != id);
        self.export_frames.len() != before
    }

    pub fn mark_all_tiles_dirty(&mut self) {
        let full = DirtyRect::full();
        for layer in &mut self.layers {
            for coord in layer.tiles.coords() {
                layer.tiles.mark_dirty(coord, full);
            }
        }
    }

    pub fn alloc_layer_identity(&mut self) -> (u32, String) {
        let uid = self.next_layer_uid;
        self.next_layer_uid = self.next_layer_uid.wrapping_add(1).max(1);
        (uid, format!("lyr_{uid}"))
    }

    pub fn layer_metas(&self) -> Vec<LayerMeta> {
        self.layers.iter().map(Layer::meta).collect()
    }

    pub fn find_layer_index_by_id(&self, id: &str) -> Option<usize> {
        self.layers.iter().position(|l| l.id == id)
    }

    pub fn find_layer_by_uid(&self, uid: u32) -> Option<&Layer> {
        self.layers.iter().find(|l| l.uid == uid)
    }

    pub fn set_active_layer(&mut self, index: usize) -> bool {
        if index < self.layers.len() {
            self.active_layer_index = index;
            true
        } else {
            false
        }
    }

    pub fn set_layer_name(&mut self, index: usize, name: &str) -> bool {
        let trimmed = name.trim();
        if trimmed.is_empty() {
            return false;
        }
        if let Some(layer) = self.layers.get_mut(index) {
            layer.name = trimmed.to_string();
            return true;
        }
        false
    }

    pub fn set_layer_visible(&mut self, index: usize, visible: bool) -> bool {
        if let Some(layer) = self.layers.get_mut(index) {
            layer.visible = visible;
            return true;
        }
        false
    }

    pub fn set_layer_locked(&mut self, index: usize, locked: bool) -> bool {
        if let Some(layer) = self.layers.get_mut(index) {
            layer.locked = locked;
            return true;
        }
        false
    }

    pub fn set_layer_opacity(&mut self, index: usize, opacity: f32) -> bool {
        if !opacity.is_finite() {
            return false;
        }
        if let Some(layer) = self.layers.get_mut(index) {
            layer.opacity = opacity.clamp(0.0, 1.0);
            return true;
        }
        false
    }

    pub fn set_layer_blend_mode(&mut self, index: usize, mode: BlendMode) -> bool {
        if let Some(layer) = self.layers.get_mut(index) {
            layer.blend_mode = mode;
            return true;
        }
        false
    }

    pub fn set_layer_alpha_lock(&mut self, index: usize, alpha_lock: bool) -> bool {
        if let Some(layer) = self.layers.get_mut(index) {
            layer.kind = LayerKind::Raster { alpha_lock };
            return true;
        }
        false
    }

    pub fn set_layer_clipping_mask(&mut self, index: usize, enabled: bool) -> bool {
        if index == 0 && enabled {
            return false;
        }
        if let Some(layer) = self.layers.get_mut(index) {
            layer.clipping_mask = enabled;
            return true;
        }
        false
    }

    pub fn set_layer_blue_pencil(
        &mut self,
        index: usize,
        enabled: bool,
        color: &str,
        strength: f32,
    ) -> bool {
        let Some(layer) = self.layers.get_mut(index) else {
            return false;
        };
        layer.blue_pencil_tint.enabled = enabled;
        if !color.trim().is_empty() {
            layer.blue_pencil_tint.color = color.trim().to_string();
        }
        if strength.is_finite() {
            layer.blue_pencil_tint.strength = strength.clamp(0.0, 1.0);
        }
        true
    }

    pub fn active_preset(&self) -> Option<&BrushPreset> {
        self.brush_presets
            .iter()
            .find(|p| p.id == self.active_preset_id)
            .or_else(|| self.brush_presets.first())
    }

    pub fn active_preset_mut(&mut self) -> Option<&mut BrushPreset> {
        let idx = self
            .brush_presets
            .iter()
            .position(|p| p.id == self.active_preset_id)
            .or_else(|| (!self.brush_presets.is_empty()).then_some(0))?;
        self.brush_presets.get_mut(idx)
    }

    pub fn select_preset(&mut self, id: &str) -> bool {
        if self.brush_presets.iter().any(|p| p.id == id) {
            self.active_preset_id = id.to_string();
            true
        } else {
            false
        }
    }

    pub fn upsert_preset(&mut self, preset: BrushPreset) -> String {
        let clean = preset.sanitized();
        let id = clean.id.clone();
        if let Some(existing) = self.brush_presets.iter_mut().find(|p| p.id == id) {
            *existing = clean;
        } else {
            self.brush_presets.push(clean);
        }
        self.active_preset_id = id.clone();
        id
    }

    pub fn delete_preset(&mut self, id: &str) -> bool {
        if self.brush_presets.len() <= 1 || id.starts_with("builtin.") {
            return false;
        }
        let Some(pos) = self.brush_presets.iter().position(|p| p.id == id) else {
            return false;
        };
        self.brush_presets.remove(pos);
        if self.active_preset_id == id {
            self.active_preset_id = self.brush_presets[0].id.clone();
        }
        true
    }

    pub fn reset_builtin_presets(&mut self) {
        let builtins = builtin_presets();
        for builtin in builtins {
            if let Some(existing) = self.brush_presets.iter_mut().find(|p| p.id == builtin.id) {
                *existing = builtin;
            } else {
                self.brush_presets.push(builtin);
            }
        }
        if !self.brush_presets.iter().any(|p| p.id == self.active_preset_id) {
            self.active_preset_id = "builtin.pencil.graphite".to_string();
        }
    }

    pub fn active_layer(&self) -> Option<&Layer> {
        self.layers.get(self.active_layer_index)
    }

    pub fn active_layer_mut(&mut self) -> Option<&mut Layer> {
        self.layers.get_mut(self.active_layer_index)
    }

    pub fn total_tile_count(&self) -> usize {
        self.layers.iter().map(|l| l.tiles.tile_count()).sum()
    }

    pub fn visible_tile_range(&self, vw: f32, vh: f32) -> TileRange {
        self.camera.visible_tile_range(vw, vh)
    }
}
