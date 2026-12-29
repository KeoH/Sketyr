use serde::{Deserialize, Serialize};

pub const BRUSH_SCHEMA_VERSION: u32 = 1;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum BrushCategory {
    Sketch,
    Ink,
    Mass,
    Airbrush,
    Eraser,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum BrushTool {
    Brush,
    Eraser,
}

/// Extensible tip kind. `custom_png` is reserved for v2 without breaking schema v1.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TipKind {
    Parametric,
    Builtin,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[repr(u8)]
pub enum PointerKind {
    Mouse = 0,
    Pen = 1,
    Touch = 2,
}

impl PointerKind {
    pub const fn from_u8(value: u8) -> Self {
        match value {
            1 => Self::Pen,
            2 => Self::Touch,
            _ => Self::Mouse,
        }
    }
}

/// Straight (non-premultiplied) RGBA8 brush color.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct BrushColor {
    pub r: u8,
    pub g: u8,
    pub b: u8,
    pub a: u8,
}

impl Default for BrushColor {
    fn default() -> Self {
        // Pure black (#000000) for graphite pencil on warm paper (#e8e4da).
        Self {
            r: 0x00,
            g: 0x00,
            b: 0x00,
            a: 0xff,
        }
    }
}

impl BrushColor {
    pub const fn rgba(r: u8, g: u8, b: u8, a: u8) -> Self {
        Self { r, g, b, a }
    }

    pub fn from_hex(hex: &str) -> Option<Self> {
        let trimmed = hex.trim().trim_start_matches('#');
        if trimmed.len() == 6 {
            let r = u8::from_str_radix(&trimmed[0..2], 16).ok()?;
            let g = u8::from_str_radix(&trimmed[2..4], 16).ok()?;
            let b = u8::from_str_radix(&trimmed[4..6], 16).ok()?;
            Some(Self { r, g, b, a: 255 })
        } else if trimmed.len() == 8 {
            let r = u8::from_str_radix(&trimmed[0..2], 16).ok()?;
            let g = u8::from_str_radix(&trimmed[2..4], 16).ok()?;
            let b = u8::from_str_radix(&trimmed[4..6], 16).ok()?;
            let a = u8::from_str_radix(&trimmed[6..8], 16).ok()?;
            Some(Self { r, g, b, a })
        } else {
            None
        }
    }

    pub fn to_hex(self) -> String {
        format!("#{:02x}{:02x}{:02x}", self.r, self.g, self.b)
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BrushTipParams {
    pub kind: TipKind,
    pub hardness: f32,
    pub roundness: f32,
    pub angle_rad: f32,
    pub follow_stroke_angle: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BrushStrokeParams {
    pub size_px: f32,
    pub min_size_px: f32,
    pub max_size_px: f32,
    pub opacity: f32,
    pub flow: f32,
    pub spacing: f32,
    pub accumulate_per_stroke: bool,
    pub stabilizer: f32,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BrushScatterParams {
    pub position_jitter: f32,
    pub size_jitter: f32,
    pub angle_jitter_rad: f32,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BrushGrainParams {
    pub builtin_id: String,
    pub enabled: bool,
    pub intensity: f32,
    pub scale: f32,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BrushDynamics {
    /// `[x0, y0, x1, y1]` linear response curve.
    pub pressure_to_size: [f32; 4],
    pub pressure_to_flow: [f32; 4],
    pub tilt_to_roundness: f32,
    pub velocity_fallback_to_size: [f32; 4],
    pub velocity_fallback_to_opacity: [f32; 4],
}

/// Evaluates a clamped linear curve `[x0, y0, x1, y1]` at `input` in `[0, 1]`.
/// Supports inverted curves (e.g. velocity fallback `[0.0, 1.0, 1.0, 0.55]`).
pub fn eval_linear_curve(curve: [f32; 4], input: f32) -> f32 {
    let x = if input.is_finite() {
        input.clamp(0.0, 1.0)
    } else {
        0.0
    };
    let [x0, y0, x1, y1] = curve;
    let span = x1 - x0;
    let t = if span.abs() <= 1e-6 {
        if x >= x0 { 1.0 } else { 0.0 }
    } else {
        ((x - x0) / span).clamp(0.0, 1.0)
    };
    let y = y0 + (y1 - y0) * t;
    if y.is_finite() { y.clamp(0.0, 1.0) } else { 0.0 }
}

fn clamp_finite(value: f32, min: f32, max: f32, fallback: f32) -> f32 {
    if value.is_finite() {
        value.clamp(min, max)
    } else {
        fallback
    }
}

fn sanitize_curve(curve: [f32; 4]) -> [f32; 4] {
    [
        clamp_finite(curve[0], 0.0, 1.0, 0.0),
        clamp_finite(curve[1], 0.0, 1.0, 0.0),
        clamp_finite(curve[2], 0.0, 1.0, 1.0),
        clamp_finite(curve[3], 0.0, 1.0, 1.0),
    ]
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BrushPreset {
    pub schema_version: u32,
    pub id: String,
    pub name: String,
    pub category: BrushCategory,
    pub tool: BrushTool,
    pub tip: BrushTipParams,
    pub stroke: BrushStrokeParams,
    pub scatter: BrushScatterParams,
    pub grain: BrushGrainParams,
    pub dynamics: BrushDynamics,
}

impl BrushPreset {
    pub fn sanitized(mut self) -> Self {
        self.tip.hardness = clamp_finite(self.tip.hardness, 0.0, 1.0, 0.7);
        self.tip.roundness = clamp_finite(self.tip.roundness, 0.05, 1.0, 1.0);
        self.tip.angle_rad = clamp_finite(
            self.tip.angle_rad,
            -std::f32::consts::PI,
            std::f32::consts::PI,
            0.0,
        );

        self.stroke.min_size_px = clamp_finite(self.stroke.min_size_px, 0.5, 500.0, 1.0);
        self.stroke.max_size_px =
            clamp_finite(self.stroke.max_size_px, self.stroke.min_size_px, 512.0, 200.0);
        self.stroke.size_px = clamp_finite(
            self.stroke.size_px,
            self.stroke.min_size_px,
            self.stroke.max_size_px,
            8.0,
        );
        self.stroke.opacity = clamp_finite(self.stroke.opacity, 0.01, 1.0, 1.0);
        self.stroke.flow = clamp_finite(self.stroke.flow, 0.01, 1.0, 1.0);
        self.stroke.spacing = clamp_finite(self.stroke.spacing, 0.04, 2.0, 0.12);
        self.stroke.stabilizer = clamp_finite(self.stroke.stabilizer, 0.0, 1.0, 0.0);

        self.scatter.position_jitter = clamp_finite(self.scatter.position_jitter, 0.0, 2.0, 0.0);
        self.scatter.size_jitter = clamp_finite(self.scatter.size_jitter, 0.0, 1.0, 0.0);
        self.scatter.angle_jitter_rad =
            clamp_finite(self.scatter.angle_jitter_rad, 0.0, std::f32::consts::PI, 0.0);

        self.grain.intensity = clamp_finite(self.grain.intensity, 0.0, 1.0, 0.0);
        self.grain.scale = clamp_finite(self.grain.scale, 0.1, 8.0, 1.0);
        if self.grain.builtin_id.trim().is_empty() {
            self.grain.builtin_id = "tooth_paper_fine".to_string();
        }

        self.dynamics.pressure_to_size = sanitize_curve(self.dynamics.pressure_to_size);
        self.dynamics.pressure_to_flow = sanitize_curve(self.dynamics.pressure_to_flow);
        self.dynamics.tilt_to_roundness =
            clamp_finite(self.dynamics.tilt_to_roundness, 0.0, 1.0, 0.0);
        self.dynamics.velocity_fallback_to_size =
            sanitize_curve(self.dynamics.velocity_fallback_to_size);
        self.dynamics.velocity_fallback_to_opacity =
            sanitize_curve(self.dynamics.velocity_fallback_to_opacity);

        self
    }

    pub fn from_json(json: &str) -> Result<Self, String> {
        let parsed: Self =
            serde_json::from_str(json).map_err(|err| format!("JSON de pincel inválido: {err}"))?;
        if parsed.schema_version != BRUSH_SCHEMA_VERSION {
            return Err(format!(
                "schemaVersion no soportado: {} (esperado {})",
                parsed.schema_version, BRUSH_SCHEMA_VERSION
            ));
        }
        if parsed.id.trim().is_empty() {
            return Err("El preset debe tener un 'id' no vacío".to_string());
        }
        if parsed.name.trim().is_empty() {
            return Err("El preset debe tener un 'name' no vacío".to_string());
        }
        Ok(parsed.sanitized())
    }

    pub fn to_json_pretty(&self) -> Result<String, String> {
        serde_json::to_string_pretty(self)
            .map_err(|err| format!("No se pudo serializar el preset: {err}"))
    }
}

/// Returns the 8 factory brush presets defined in RF-04.
pub fn builtin_presets() -> Vec<BrushPreset> {
    vec![
        BrushPreset {
            schema_version: BRUSH_SCHEMA_VERSION,
            id: "builtin.pencil.graphite".to_string(),
            name: "Lápiz grafito".to_string(),
            category: BrushCategory::Sketch,
            tool: BrushTool::Brush,
            tip: BrushTipParams {
                kind: TipKind::Parametric,
                hardness: 0.65,
                roundness: 0.82,
                angle_rad: 0.52,
                follow_stroke_angle: false,
            },
            stroke: BrushStrokeParams {
                size_px: 6.0,
                min_size_px: 1.0,
                max_size_px: 200.0,
                opacity: 0.78,
                flow: 0.55,
                spacing: 0.14,
                accumulate_per_stroke: true,
                stabilizer: 0.25,
            },
            scatter: BrushScatterParams {
                position_jitter: 0.06,
                size_jitter: 0.08,
                angle_jitter_rad: 0.35,
            },
            grain: BrushGrainParams {
                builtin_id: "tooth_paper_fine".to_string(),
                enabled: true,
                intensity: 0.38,
                scale: 1.25,
            },
            dynamics: BrushDynamics {
                pressure_to_size: [0.0, 0.35, 1.0, 1.0],
                pressure_to_flow: [0.0, 0.18, 1.0, 1.0],
                tilt_to_roundness: 0.45,
                velocity_fallback_to_size: [0.0, 1.0, 1.0, 0.55],
                velocity_fallback_to_opacity: [0.0, 0.95, 1.0, 0.45],
            },
        },
        BrushPreset {
            schema_version: BRUSH_SCHEMA_VERSION,
            id: "builtin.pencil.blue".to_string(),
            name: "Lápiz azul de encaje".to_string(),
            category: BrushCategory::Sketch,
            tool: BrushTool::Brush,
            tip: BrushTipParams {
                kind: TipKind::Parametric,
                hardness: 0.55,
                roundness: 0.85,
                angle_rad: 0.40,
                follow_stroke_angle: false,
            },
            stroke: BrushStrokeParams {
                size_px: 5.0,
                min_size_px: 1.0,
                max_size_px: 160.0,
                opacity: 0.65,
                flow: 0.48,
                spacing: 0.14,
                accumulate_per_stroke: true,
                stabilizer: 0.30,
            },
            scatter: BrushScatterParams {
                position_jitter: 0.05,
                size_jitter: 0.06,
                angle_jitter_rad: 0.25,
            },
            grain: BrushGrainParams {
                builtin_id: "tooth_paper_fine".to_string(),
                enabled: true,
                intensity: 0.42,
                scale: 1.15,
            },
            dynamics: BrushDynamics {
                pressure_to_size: [0.0, 0.40, 1.0, 1.0],
                pressure_to_flow: [0.0, 0.20, 1.0, 1.0],
                tilt_to_roundness: 0.40,
                velocity_fallback_to_size: [0.0, 1.0, 1.0, 0.60],
                velocity_fallback_to_opacity: [0.0, 0.90, 1.0, 0.45],
            },
        },
        BrushPreset {
            schema_version: BRUSH_SCHEMA_VERSION,
            id: "builtin.ink.fineliner".to_string(),
            name: "Estilógrafo / tinta seca".to_string(),
            category: BrushCategory::Ink,
            tool: BrushTool::Brush,
            tip: BrushTipParams {
                kind: TipKind::Parametric,
                hardness: 0.92,
                roundness: 0.95,
                angle_rad: 0.0,
                follow_stroke_angle: false,
            },
            stroke: BrushStrokeParams {
                size_px: 4.0,
                min_size_px: 1.0,
                max_size_px: 120.0,
                opacity: 1.0,
                flow: 0.95,
                spacing: 0.10,
                accumulate_per_stroke: true,
                stabilizer: 0.45,
            },
            scatter: BrushScatterParams {
                position_jitter: 0.0,
                size_jitter: 0.0,
                angle_jitter_rad: 0.0,
            },
            grain: BrushGrainParams {
                builtin_id: "tooth_paper_fine".to_string(),
                enabled: false,
                intensity: 0.15,
                scale: 1.0,
            },
            dynamics: BrushDynamics {
                pressure_to_size: [0.0, 0.45, 1.0, 1.0],
                pressure_to_flow: [0.0, 0.85, 1.0, 1.0],
                tilt_to_roundness: 0.0,
                velocity_fallback_to_size: [0.0, 1.0, 1.0, 0.65],
                velocity_fallback_to_opacity: [0.0, 1.0, 1.0, 0.92],
            },
        },
        BrushPreset {
            schema_version: BRUSH_SCHEMA_VERSION,
            id: "builtin.marker.chisel".to_string(),
            name: "Rotulador / marker".to_string(),
            category: BrushCategory::Ink,
            tool: BrushTool::Brush,
            tip: BrushTipParams {
                kind: TipKind::Parametric,
                hardness: 0.80,
                roundness: 0.42,
                angle_rad: 0.52,
                follow_stroke_angle: false,
            },
            stroke: BrushStrokeParams {
                size_px: 22.0,
                min_size_px: 2.0,
                max_size_px: 260.0,
                opacity: 0.42,
                flow: 0.85,
                spacing: 0.08,
                accumulate_per_stroke: false,
                stabilizer: 0.20,
            },
            scatter: BrushScatterParams {
                position_jitter: 0.0,
                size_jitter: 0.0,
                angle_jitter_rad: 0.0,
            },
            grain: BrushGrainParams {
                builtin_id: "tooth_paper_fine".to_string(),
                enabled: false,
                intensity: 0.20,
                scale: 1.0,
            },
            dynamics: BrushDynamics {
                pressure_to_size: [0.0, 0.80, 1.0, 1.0],
                pressure_to_flow: [0.0, 0.70, 1.0, 1.0],
                tilt_to_roundness: 0.20,
                velocity_fallback_to_size: [0.0, 1.0, 1.0, 0.90],
                velocity_fallback_to_opacity: [0.0, 1.0, 1.0, 0.85],
            },
        },
        BrushPreset {
            schema_version: BRUSH_SCHEMA_VERSION,
            id: "builtin.mass.silhouette".to_string(),
            name: "Pincel de masa / silueta".to_string(),
            category: BrushCategory::Mass,
            tool: BrushTool::Brush,
            tip: BrushTipParams {
                kind: TipKind::Parametric,
                hardness: 0.95,
                roundness: 1.0,
                angle_rad: 0.0,
                follow_stroke_angle: false,
            },
            stroke: BrushStrokeParams {
                size_px: 34.0,
                min_size_px: 2.0,
                max_size_px: 360.0,
                opacity: 1.0,
                flow: 1.0,
                spacing: 0.10,
                accumulate_per_stroke: true,
                stabilizer: 0.15,
            },
            scatter: BrushScatterParams {
                position_jitter: 0.0,
                size_jitter: 0.0,
                angle_jitter_rad: 0.0,
            },
            grain: BrushGrainParams {
                builtin_id: "tooth_paper_fine".to_string(),
                enabled: false,
                intensity: 0.0,
                scale: 1.0,
            },
            dynamics: BrushDynamics {
                pressure_to_size: [0.0, 0.55, 1.0, 1.0],
                pressure_to_flow: [0.0, 1.0, 1.0, 1.0],
                tilt_to_roundness: 0.0,
                velocity_fallback_to_size: [0.0, 1.0, 1.0, 0.80],
                velocity_fallback_to_opacity: [0.0, 1.0, 1.0, 1.0],
            },
        },
        BrushPreset {
            schema_version: BRUSH_SCHEMA_VERSION,
            id: "builtin.airbrush.soft".to_string(),
            name: "Aerógrafo suave".to_string(),
            category: BrushCategory::Airbrush,
            tool: BrushTool::Brush,
            tip: BrushTipParams {
                kind: TipKind::Parametric,
                hardness: 0.0,
                roundness: 1.0,
                angle_rad: 0.0,
                follow_stroke_angle: false,
            },
            stroke: BrushStrokeParams {
                size_px: 48.0,
                min_size_px: 4.0,
                max_size_px: 420.0,
                opacity: 0.55,
                flow: 0.18,
                spacing: 0.12,
                accumulate_per_stroke: true,
                stabilizer: 0.15,
            },
            scatter: BrushScatterParams {
                position_jitter: 0.0,
                size_jitter: 0.0,
                angle_jitter_rad: 0.0,
            },
            grain: BrushGrainParams {
                builtin_id: "tooth_paper_fine".to_string(),
                enabled: false,
                intensity: 0.0,
                scale: 1.0,
            },
            dynamics: BrushDynamics {
                pressure_to_size: [0.0, 0.65, 1.0, 1.0],
                pressure_to_flow: [0.0, 0.15, 1.0, 1.0],
                tilt_to_roundness: 0.0,
                velocity_fallback_to_size: [0.0, 1.0, 1.0, 0.85],
                velocity_fallback_to_opacity: [0.0, 1.0, 1.0, 0.55],
            },
        },
        BrushPreset {
            schema_version: BRUSH_SCHEMA_VERSION,
            id: "builtin.eraser.hard".to_string(),
            name: "Goma dura".to_string(),
            category: BrushCategory::Eraser,
            tool: BrushTool::Eraser,
            tip: BrushTipParams {
                kind: TipKind::Parametric,
                hardness: 0.92,
                roundness: 1.0,
                angle_rad: 0.0,
                follow_stroke_angle: false,
            },
            stroke: BrushStrokeParams {
                size_px: 24.0,
                min_size_px: 1.0,
                max_size_px: 360.0,
                opacity: 1.0,
                flow: 1.0,
                spacing: 0.10,
                accumulate_per_stroke: true,
                stabilizer: 0.10,
            },
            scatter: BrushScatterParams {
                position_jitter: 0.0,
                size_jitter: 0.0,
                angle_jitter_rad: 0.0,
            },
            grain: BrushGrainParams {
                builtin_id: "tooth_paper_fine".to_string(),
                enabled: false,
                intensity: 0.0,
                scale: 1.0,
            },
            dynamics: BrushDynamics {
                pressure_to_size: [0.0, 0.70, 1.0, 1.0],
                pressure_to_flow: [0.0, 1.0, 1.0, 1.0],
                tilt_to_roundness: 0.0,
                velocity_fallback_to_size: [0.0, 1.0, 1.0, 0.90],
                velocity_fallback_to_opacity: [0.0, 1.0, 1.0, 1.0],
            },
        },
        BrushPreset {
            schema_version: BRUSH_SCHEMA_VERSION,
            id: "builtin.eraser.kneaded".to_string(),
            name: "Goma amasable".to_string(),
            category: BrushCategory::Eraser,
            tool: BrushTool::Eraser,
            tip: BrushTipParams {
                kind: TipKind::Parametric,
                hardness: 0.18,
                roundness: 0.90,
                angle_rad: 0.0,
                follow_stroke_angle: false,
            },
            stroke: BrushStrokeParams {
                size_px: 36.0,
                min_size_px: 2.0,
                max_size_px: 380.0,
                opacity: 0.65,
                flow: 0.32,
                spacing: 0.14,
                accumulate_per_stroke: true,
                stabilizer: 0.15,
            },
            scatter: BrushScatterParams {
                position_jitter: 0.04,
                size_jitter: 0.06,
                angle_jitter_rad: 0.25,
            },
            grain: BrushGrainParams {
                builtin_id: "tooth_paper_rough".to_string(),
                enabled: true,
                intensity: 0.30,
                scale: 1.15,
            },
            dynamics: BrushDynamics {
                pressure_to_size: [0.0, 0.60, 1.0, 1.0],
                pressure_to_flow: [0.0, 0.22, 1.0, 1.0],
                tilt_to_roundness: 0.20,
                velocity_fallback_to_size: [0.0, 1.0, 1.0, 0.80],
                velocity_fallback_to_opacity: [0.0, 0.95, 1.0, 0.50],
            },
        },
    ]
}
