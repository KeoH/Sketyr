use serde::{Deserialize, Serialize};

use crate::brush::BrushPreset;
use crate::camera::Camera;
use crate::document::{BlendMode, BluePencilTint, PaperConfig, SCHEMA_VERSION};
use crate::export::ExportFrame;
use crate::guides::GuidesConfig;
use crate::symmetry::SymmetryConfig;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppMetaDto {
    pub id: String,
    pub version: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectMetaDto {
    pub name: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LayerDto {
    pub id: String,
    pub name: String,
    pub kind: String,
    pub alpha_lock: bool,
    pub visible: bool,
    pub locked: bool,
    pub opacity: f32,
    pub blend_mode: BlendMode,
    pub clipping_mask: bool,
    pub blue_pencil_tint: BluePencilTint,
    pub tiles: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReferenceDto {
    pub id: String,
    pub file: String,
    pub label: String,
    pub mime: String,
    pub width: u32,
    pub height: u32,
    pub x: f32,
    pub y: f32,
    pub scale: f32,
    pub rotation_rad: f32,
    pub flip_x: bool,
    pub opacity: f32,
    pub locked: bool,
    pub visible: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReferencesDto {
    pub visible: bool,
    pub above_layers: bool,
    pub items: Vec<ReferenceDto>,
}

/// Serialized `project.json` stored inside `.sketyr` ZIP archives (PRD §5).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectManifest {
    pub schema_version: u32,
    pub app: AppMetaDto,
    pub project: ProjectMetaDto,
    pub camera: Camera,
    pub paper: PaperConfig,
    pub symmetry: SymmetryConfig,
    pub guides: GuidesConfig,
    pub layers: Vec<LayerDto>,
    pub active_layer_index: usize,
    pub references: ReferencesDto,
    pub export_frames: Vec<ExportFrame>,
    #[serde(default)]
    pub brush_preset_overrides: Vec<BrushPreset>,
    #[serde(default)]
    pub active_preset_id: String,
    #[serde(default)]
    pub brush_color_hex: String,
}

impl ProjectManifest {
    pub fn app_meta() -> AppMetaDto {
        AppMetaDto {
            id: "dev.sketyr.studio".to_string(),
            version: env!("CARGO_PKG_VERSION").to_string(),
        }
    }

    pub fn validate(&self) -> Result<(), String> {
        if self.schema_version != SCHEMA_VERSION {
            return Err(format!(
                "schemaVersion no soportado: {} (esperado {SCHEMA_VERSION})",
                self.schema_version
            ));
        }
        Ok(())
    }
}
