use sketyr_core::{
    add_layer_with_history, apply_lasso_fill, clear_active_layer_with_history,
    delete_layer_with_history, document_content_bounds, duplicate_layer_with_history,
    export_layer_png, export_region_png, merge_down_with_history, read_sketyr_bytes,
    reorder_layer_with_history, write_sketyr_bytes, BlendMode, BrushColor, BrushPreset, Document,
    FloatingSelection, HistoryStack, LassoFillMode, PointerKind, StrokeEngine, StrokeInput,
    SymmetryMode, TileCoord, TransformParams, TILE_BYTES, TILE_SIZE,
};
use wasm_bindgen::prelude::*;

/// Stateful WASM handle wrapping a `sketyr_core::Document`, brush engine, and undo/redo history.
#[wasm_bindgen]
pub struct SketyrSession {
    doc: Document,
    stroke_engine: StrokeEngine,
    history: HistoryStack,
    floating_selection: Option<FloatingSelection>,
    stroke_counter: u64,
}

impl Default for SketyrSession {
    fn default() -> Self {
        Self::new()
    }
}

#[wasm_bindgen]
impl SketyrSession {
    #[wasm_bindgen(constructor)]
    pub fn new() -> Self {
        Self {
            doc: Document::new("Sin título"),
            stroke_engine: StrokeEngine::new(),
            history: HistoryStack::default(),
            floating_selection: None,
            stroke_counter: 1,
        }
    }

    pub fn schema_version(&self) -> u32 {
        self.doc.schema_version
    }

    pub fn tile_size(&self) -> u32 {
        TILE_SIZE as u32
    }

    pub fn tile_byte_len(&self) -> usize {
        TILE_BYTES
    }

    pub fn layer_count(&self) -> usize {
        self.doc.layers.len()
    }

    pub fn total_tile_count(&self) -> usize {
        self.doc.total_tile_count()
    }

    // --- Camera ---

    pub fn pan_by_screen_delta(&mut self, dx: f32, dy: f32) {
        self.doc.camera.pan_by_screen_delta(dx, dy);
    }

    pub fn zoom_at_screen_point(&mut self, factor: f32, sx: f32, sy: f32, vw: f32, vh: f32) {
        self.doc.camera.zoom_at_screen_point(factor, sx, sy, vw, vh);
    }

    pub fn rotate_by(&mut self, delta_rad: f32) {
        self.doc.camera.rotate_by(delta_rad);
    }

    pub fn set_rotation_snapped(&mut self, rad: f32, snap_step_rad: f32) {
        self.doc.camera.set_rotation_snapped(rad, snap_step_rad);
    }

    pub fn reset_rotation(&mut self) {
        self.doc.camera.reset_rotation();
    }

    pub fn toggle_flip_x(&mut self) {
        self.doc.camera.toggle_flip_x();
    }

    pub fn reset_view(&mut self) {
        self.doc.camera.reset();
    }

    pub fn get_camera_json(&self) -> String {
        serde_json::to_string(&self.doc.camera).unwrap_or_else(|_| "{}".to_string())
    }

    pub fn screen_to_world_x(&self, sx: f32, sy: f32, vw: f32, vh: f32) -> f32 {
        self.doc.camera.screen_to_world(sx, sy, vw, vh).0
    }

    pub fn screen_to_world_y(&self, sx: f32, sy: f32, vw: f32, vh: f32) -> f32 {
        self.doc.camera.screen_to_world(sx, sy, vw, vh).1
    }

    pub fn visible_tile_range_json(&self, vw: f32, vh: f32) -> String {
        let range = self.doc.visible_tile_range(vw, vh);
        serde_json::to_string(&range).unwrap_or_else(|_| "{}".to_string())
    }

    // --- Paper ---

    pub fn get_paper_json(&self) -> String {
        serde_json::to_string(&self.doc.paper).unwrap_or_else(|_| "{}".to_string())
    }

    pub fn set_paper_preset(&mut self, hex: &str, r: f32, g: f32, b: f32) {
        self.doc.paper.set_preset(hex, r, g, b);
    }

    pub fn set_grain_enabled(&mut self, enabled: bool) {
        self.doc.paper.grain_enabled = enabled;
    }

    pub fn set_grain_intensity(&mut self, intensity: f32) {
        self.doc.paper.set_grain_intensity(intensity);
    }

    pub fn set_grid_enabled(&mut self, enabled: bool) {
        self.doc.paper.grid_enabled = enabled;
    }

    pub fn set_grid_spacing(&mut self, spacing: f32) {
        self.doc.paper.set_grid_spacing(spacing);
    }

    // --- Brush Presets & Controls ---

    pub fn get_presets_json(&self) -> String {
        serde_json::to_string(&self.doc.brush_presets).unwrap_or_else(|_| "[]".to_string())
    }

    pub fn get_active_preset_json(&self) -> String {
        self.doc
            .active_preset()
            .and_then(|p| serde_json::to_string(p).ok())
            .unwrap_or_else(|| "null".to_string())
    }

    pub fn select_preset(&mut self, id: &str) -> bool {
        self.doc.select_preset(id)
    }

    pub fn update_active_preset_json(&mut self, json: &str) -> Result<(), JsValue> {
        let parsed = BrushPreset::from_json(json).map_err(|e| JsValue::from_str(&e))?;
        self.doc.upsert_preset(parsed);
        Ok(())
    }

    pub fn upsert_preset_json(&mut self, json: &str) -> Result<String, JsValue> {
        let parsed = BrushPreset::from_json(json).map_err(|e| JsValue::from_str(&e))?;
        Ok(self.doc.upsert_preset(parsed))
    }

    pub fn delete_preset(&mut self, id: &str) -> bool {
        self.doc.delete_preset(id)
    }

    pub fn reset_builtin_presets(&mut self) {
        self.doc.reset_builtin_presets();
    }

    pub fn get_brush_color_hex(&self) -> String {
        self.doc.brush_color.to_hex()
    }

    pub fn set_brush_color(&mut self, r: u8, g: u8, b: u8, a: u8) {
        self.doc.brush_color = BrushColor::rgba(r, g, b, a);
    }

    pub fn set_brush_size(&mut self, size_px: f32) {
        if let Some(preset) = self.doc.active_preset_mut() {
            if size_px.is_finite() {
                preset.stroke.size_px =
                    size_px.clamp(preset.stroke.min_size_px, preset.stroke.max_size_px);
            }
        }
    }

    pub fn set_brush_opacity(&mut self, opacity: f32) {
        if let Some(preset) = self.doc.active_preset_mut() {
            if opacity.is_finite() {
                preset.stroke.opacity = opacity.clamp(0.01, 1.0);
            }
        }
    }

    pub fn set_brush_flow(&mut self, flow: f32) {
        if let Some(preset) = self.doc.active_preset_mut() {
            if flow.is_finite() {
                preset.stroke.flow = flow.clamp(0.01, 1.0);
            }
        }
    }

    pub fn set_brush_stabilizer(&mut self, stabilizer: f32) {
        if let Some(preset) = self.doc.active_preset_mut() {
            if stabilizer.is_finite() {
                preset.stroke.stabilizer = stabilizer.clamp(0.0, 1.0);
            }
        }
    }

    // --- Hot-Path Stroke API (primitive args, zero JSON) ---

    #[allow(clippy::too_many_arguments)]
    pub fn stroke_begin(
        &mut self,
        wx: f32,
        wy: f32,
        pressure: f32,
        tilt_x: f32,
        tilt_y: f32,
        timestamp_ms: f64,
        pointer_kind: u8,
    ) -> bool {
        let Some(preset) = self.doc.active_preset().cloned() else {
            return false;
        };
        let seed = self.stroke_counter;
        self.stroke_counter = self.stroke_counter.wrapping_add(1);
        let input = StrokeInput {
            x: wx,
            y: wy,
            pressure,
            tilt_x,
            tilt_y,
            timestamp_ms,
            pointer_kind: PointerKind::from_u8(pointer_kind),
        };
        let color = self.doc.brush_color;
        self.stroke_engine
            .begin_stroke(&mut self.doc, preset, color, input, seed)
    }

    #[allow(clippy::too_many_arguments)]
    pub fn stroke_push(
        &mut self,
        wx: f32,
        wy: f32,
        pressure: f32,
        tilt_x: f32,
        tilt_y: f32,
        timestamp_ms: f64,
        pointer_kind: u8,
    ) {
        let input = StrokeInput {
            x: wx,
            y: wy,
            pressure,
            tilt_x,
            tilt_y,
            timestamp_ms,
            pointer_kind: PointerKind::from_u8(pointer_kind),
        };
        self.stroke_engine.push_point(&mut self.doc, input);
    }

    pub fn stroke_end(&mut self) -> bool {
        self.stroke_engine
            .end_stroke(&mut self.doc, &mut self.history)
    }

    pub fn stroke_cancel(&mut self) {
        self.stroke_engine.cancel_stroke(&mut self.doc);
    }

    pub fn is_stroke_active(&self) -> bool {
        self.stroke_engine.is_active()
    }

    // --- Symmetry ---

    pub fn get_symmetry_json(&self) -> String {
        serde_json::to_string(&self.doc.symmetry).unwrap_or_else(|_| "{}".to_string())
    }

    pub fn set_symmetry_enabled(&mut self, enabled: bool) {
        self.doc.symmetry.enabled = enabled;
    }

    pub fn toggle_symmetry(&mut self) -> bool {
        self.doc.symmetry.enabled = !self.doc.symmetry.enabled;
        self.doc.symmetry.enabled
    }

    pub fn set_symmetry_mode(&mut self, mode: &str) {
        self.doc.symmetry.mode = if mode == "radial" {
            SymmetryMode::Radial
        } else {
            SymmetryMode::Linear
        };
    }

    pub fn set_symmetry_origin(&mut self, x: f32, y: f32) {
        self.doc.symmetry.origin_x = x;
        self.doc.symmetry.origin_y = y;
        self.doc.symmetry.sanitized();
    }

    pub fn set_symmetry_angle(&mut self, angle_rad: f32) {
        self.doc.symmetry.angle_rad = angle_rad;
        self.doc.symmetry.sanitized();
    }

    pub fn set_symmetry_angle_snapped(&mut self, angle_rad: f32, snap_step_rad: f32) {
        self.doc.symmetry.set_angle_snapped(angle_rad, snap_step_rad);
    }

    pub fn set_symmetry_from_two_points(
        &mut self,
        ax: f32,
        ay: f32,
        bx: f32,
        by: f32,
        snap_45: bool,
    ) {
        self.doc
            .symmetry
            .set_from_two_points(ax, ay, bx, by, snap_45);
    }

    pub fn set_symmetry_radial_segments(&mut self, segments: u32) {
        self.doc.symmetry.radial_segments = segments;
        self.doc.symmetry.sanitized();
    }

    pub fn set_symmetry_kaleidoscope(&mut self, enabled: bool) {
        self.doc.symmetry.kaleidoscope = enabled;
    }

    // --- Lasso Fill ---

    pub fn apply_lasso_fill(&mut self, coords: &[f32], subtract: bool) -> bool {
        if coords.len() < 6 {
            return false;
        }
        let mut poly = Vec::with_capacity(coords.len() / 2);
        for pair in coords.chunks_exact(2) {
            poly.push((pair[0], pair[1]));
        }
        let mode = if subtract {
            LassoFillMode::Subtract
        } else {
            LassoFillMode::Add
        };
        let color = self.doc.brush_color;
        apply_lasso_fill(&mut self.doc, &mut self.history, &poly, mode, color)
    }

    // --- Quick Transform (FloatingSelection) ---

    pub fn begin_transform_selection(&mut self, coords: &[f32]) -> String {
        if let Some(prev) = self.floating_selection.take() {
            prev.commit(&mut self.doc, &mut self.history);
        }
        if coords.len() < 6 {
            return "null".to_string();
        }
        let mut poly = Vec::with_capacity(coords.len() / 2);
        for pair in coords.chunks_exact(2) {
            poly.push((pair[0], pair[1]));
        }
        match FloatingSelection::extract_from_lasso(&mut self.doc, &poly) {
            Some(sel) => {
                let json = serde_json::to_string(&sel.info()).unwrap_or_else(|_| "null".to_string());
                self.floating_selection = Some(sel);
                json
            }
            None => "null".to_string(),
        }
    }

    pub fn get_floating_selection_json(&self) -> String {
        self.floating_selection
            .as_ref()
            .and_then(|s| serde_json::to_string(&s.info()).ok())
            .unwrap_or_else(|| "null".to_string())
    }

    #[allow(clippy::too_many_arguments)]
    pub fn set_transform_params(
        &mut self,
        tx: f32,
        ty: f32,
        scale_x: f32,
        scale_y: f32,
        rotation_rad: f32,
        flip_x: bool,
        flip_y: bool,
    ) {
        if let Some(sel) = self.floating_selection.as_mut() {
            sel.set_transform(TransformParams {
                tx,
                ty,
                scale_x,
                scale_y,
                rotation_rad,
                flip_x,
                flip_y,
            });
        }
    }

    pub fn commit_transform(&mut self) -> bool {
        let Some(sel) = self.floating_selection.take() else {
            return false;
        };
        sel.commit(&mut self.doc, &mut self.history)
    }

    pub fn cancel_transform(&mut self) -> bool {
        let Some(sel) = self.floating_selection.take() else {
            return false;
        };
        sel.cancel(&mut self.doc);
        true
    }

    pub fn has_floating_selection(&self) -> bool {
        self.floating_selection.is_some()
    }

    pub fn floating_selection_ptr(&self) -> usize {
        self.floating_selection
            .as_ref()
            .map(|s| s.as_ptr() as usize)
            .unwrap_or(0)
    }

    pub fn floating_selection_byte_len(&self) -> usize {
        self.floating_selection
            .as_ref()
            .map(FloatingSelection::byte_len)
            .unwrap_or(0)
    }

    // --- Proportion Guides ---

    pub fn get_guides_json(&self) -> String {
        serde_json::to_string(&self.doc.guides).unwrap_or_else(|_| "{}".to_string())
    }

    pub fn set_guides_visible(&mut self, visible: bool) {
        self.doc.guides.visible = visible;
    }

    pub fn add_horizontal_guide(&mut self, y: f32, label: &str) -> String {
        self.doc.guides.add_horizontal(y, label)
    }

    pub fn move_horizontal_guide(&mut self, id: &str, y: f32) -> bool {
        self.doc.guides.move_horizontal(id, y)
    }

    pub fn remove_horizontal_guide(&mut self, id: &str) -> bool {
        self.doc.guides.remove_horizontal(id)
    }

    pub fn add_head_ruler(
        &mut self,
        x: f32,
        top_y: f32,
        bottom_y: f32,
        heads: u32,
        label: &str,
    ) -> String {
        self.doc
            .guides
            .add_head_ruler(x, top_y, bottom_y, heads, label)
    }

    pub fn update_head_ruler(
        &mut self,
        id: &str,
        x: f32,
        top_y: f32,
        bottom_y: f32,
        heads: u32,
    ) -> bool {
        self.doc
            .guides
            .update_head_ruler(id, x, top_y, bottom_y, heads)
    }

    pub fn remove_head_ruler(&mut self, id: &str) -> bool {
        self.doc.guides.remove_head_ruler(id)
    }

    pub fn add_body_proportion_preset(&mut self, center_y: f32, total_height: f32) {
        self.doc
            .guides
            .add_body_proportion_preset(center_y, total_height);
    }

    pub fn clear_guides(&mut self) {
        self.doc.guides.clear();
    }

    // --- Layers ---

    pub fn get_layers_json(&self) -> String {
        serde_json::to_string(&self.doc.layer_metas()).unwrap_or_else(|_| "[]".to_string())
    }

    pub fn active_layer_index(&self) -> usize {
        self.doc.active_layer_index
    }

    pub fn set_active_layer(&mut self, idx: usize) -> bool {
        self.doc.set_active_layer(idx)
    }

    pub fn add_layer(&mut self, name: &str) -> bool {
        add_layer_with_history(&mut self.doc, &mut self.history, name);
        true
    }

    pub fn duplicate_layer(&mut self, idx: usize) -> bool {
        duplicate_layer_with_history(&mut self.doc, &mut self.history, idx).is_some()
    }

    pub fn delete_layer(&mut self, idx: usize) -> bool {
        delete_layer_with_history(&mut self.doc, &mut self.history, idx)
    }

    pub fn reorder_layer(&mut self, from: usize, to: usize) -> bool {
        reorder_layer_with_history(&mut self.doc, &mut self.history, from, to)
    }

    pub fn merge_layer_down(&mut self, idx: usize) -> bool {
        merge_down_with_history(&mut self.doc, &mut self.history, idx)
    }

    pub fn set_layer_name(&mut self, idx: usize, name: &str) -> bool {
        self.doc.set_layer_name(idx, name)
    }

    pub fn set_layer_visible(&mut self, idx: usize, visible: bool) -> bool {
        self.doc.set_layer_visible(idx, visible)
    }

    pub fn set_layer_locked(&mut self, idx: usize, locked: bool) -> bool {
        self.doc.set_layer_locked(idx, locked)
    }

    pub fn set_layer_opacity(&mut self, idx: usize, opacity: f32) -> bool {
        self.doc.set_layer_opacity(idx, opacity)
    }

    pub fn set_layer_blend_mode(&mut self, idx: usize, mode: &str) -> bool {
        let parsed = match mode {
            "multiply" => BlendMode::Multiply,
            "screen" => BlendMode::Screen,
            "overlay" => BlendMode::Overlay,
            _ => BlendMode::Normal,
        };
        self.doc.set_layer_blend_mode(idx, parsed)
    }

    pub fn set_layer_alpha_lock(&mut self, idx: usize, enabled: bool) -> bool {
        self.doc.set_layer_alpha_lock(idx, enabled)
    }

    pub fn set_layer_clipping_mask(&mut self, idx: usize, enabled: bool) -> bool {
        self.doc.set_layer_clipping_mask(idx, enabled)
    }

    pub fn set_layer_blue_pencil(
        &mut self,
        idx: usize,
        enabled: bool,
        color: &str,
        strength: f32,
    ) -> bool {
        self.doc
            .set_layer_blue_pencil(idx, enabled, color, strength)
    }

    // --- Floating References ---

    pub fn get_references_json(&self) -> String {
        serde_json::to_string(&self.doc.references).unwrap_or_else(|_| "{}".to_string())
    }

    pub fn set_references_visible(&mut self, visible: bool) {
        self.doc.references.visible = visible;
    }

    pub fn set_references_above_layers(&mut self, above: bool) {
        self.doc.references.above_layers = above;
    }

    pub fn add_reference(
        &mut self,
        label: &str,
        mime: &str,
        width: u32,
        height: u32,
        x: f32,
        y: f32,
    ) -> String {
        self.doc.references.add(label, mime, width, height, x, y)
    }

    pub fn update_reference_transform(
        &mut self,
        id: &str,
        x: f32,
        y: f32,
        scale: f32,
        rotation_rad: f32,
        flip_x: bool,
    ) -> bool {
        self.doc
            .references
            .update_transform(id, x, y, scale, rotation_rad, flip_x)
    }

    pub fn set_reference_opacity(&mut self, id: &str, opacity: f32) -> bool {
        self.doc.references.set_opacity(id, opacity)
    }

    pub fn set_reference_flip_x(&mut self, id: &str, flip_x: bool) -> bool {
        self.doc.references.set_flip_x(id, flip_x)
    }

    pub fn set_reference_locked(&mut self, id: &str, locked: bool) -> bool {
        self.doc.references.set_locked(id, locked)
    }

    pub fn set_reference_visible(&mut self, id: &str, visible: bool) -> bool {
        self.doc.references.set_visible(id, visible)
    }

    pub fn remove_reference(&mut self, id: &str) -> bool {
        self.doc.reference_blobs.remove(id);
        self.doc.references.remove(id)
    }

    pub fn set_reference_bytes(&mut self, id: &str, bytes: &[u8]) -> bool {
        if self.doc.references.items.iter().any(|r| r.id == id) {
            self.doc.reference_blobs.insert(id.to_string(), bytes.to_vec());
            true
        } else {
            false
        }
    }

    pub fn get_reference_bytes(&self, id: &str) -> Vec<u8> {
        self.doc
            .reference_blobs
            .get(id)
            .cloned()
            .unwrap_or_default()
    }

    // --- Document Lifecycle & .sketyr Archive ---

    pub fn get_document_name(&self) -> String {
        self.doc.name.clone()
    }

    pub fn set_document_name(&mut self, name: &str) {
        let trimmed = name.trim();
        if !trimmed.is_empty() {
            self.doc.name = trimmed.to_string();
        }
    }

    pub fn new_document(&mut self, name: &str) {
        let label = if name.trim().is_empty() {
            "Sin título"
        } else {
            name.trim()
        };
        self.doc = Document::new(label);
        self.doc.mark_all_tiles_dirty();
        self.stroke_engine = StrokeEngine::new();
        self.history.clear();
        self.floating_selection = None;
    }

    pub fn export_sketyr_bytes(&self) -> Result<Vec<u8>, JsValue> {
        write_sketyr_bytes(&self.doc).map_err(|e| JsValue::from_str(&e.to_string()))
    }

    pub fn load_sketyr_bytes(&mut self, bytes: &[u8]) -> Result<(), JsValue> {
        let loaded = read_sketyr_bytes(bytes).map_err(|e| JsValue::from_str(&e.to_string()))?;
        self.doc = loaded;
        self.stroke_engine = StrokeEngine::new();
        self.history.clear();
        self.floating_selection = None;
        Ok(())
    }

    // --- Export Frames & PNG Export ---

    pub fn get_export_frames_json(&self) -> String {
        serde_json::to_string(&self.doc.export_frames).unwrap_or_else(|_| "[]".to_string())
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
        self.doc.add_export_frame(name, preset, x, y, width, height)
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
        self.doc
            .update_export_frame(id, name, x, y, width, height)
    }

    pub fn remove_export_frame(&mut self, id: &str) -> bool {
        self.doc.remove_export_frame(id)
    }

    pub fn content_bounds_json(&self) -> String {
        match document_content_bounds(&self.doc, 16) {
            Some(b) => serde_json::to_string(&b).unwrap_or_else(|_| "null".to_string()),
            None => "null".to_string(),
        }
    }

    pub fn export_region_png(
        &self,
        x: i32,
        y: i32,
        width: u32,
        height: u32,
        include_paper: bool,
        apply_blue_pencil: bool,
    ) -> Result<Vec<u8>, JsValue> {
        export_region_png(
            &self.doc,
            x,
            y,
            width,
            height,
            include_paper,
            apply_blue_pencil,
        )
        .map_err(|e| JsValue::from_str(&e))
    }

    pub fn export_layer_png(
        &self,
        layer_idx: usize,
        x: i32,
        y: i32,
        width: u32,
        height: u32,
        apply_blue_pencil: bool,
    ) -> Result<Vec<u8>, JsValue> {
        export_layer_png(&self.doc, layer_idx, x, y, width, height, apply_blue_pencil)
            .map_err(|e| JsValue::from_str(&e))
    }

    // --- History & Layer Operations ---

    pub fn undo(&mut self) -> bool {
        self.history.undo(&mut self.doc)
    }

    pub fn redo(&mut self) -> bool {
        self.history.redo(&mut self.doc)
    }

    pub fn can_undo(&self) -> bool {
        self.history.can_undo()
    }

    pub fn can_redo(&self) -> bool {
        self.history.can_redo()
    }

    pub fn undo_count(&self) -> usize {
        self.history.undo_count()
    }

    pub fn redo_count(&self) -> usize {
        self.history.redo_count()
    }

    pub fn history_memory_bytes(&self) -> usize {
        self.history.memory_bytes()
    }

    pub fn clear_active_layer(&mut self) -> bool {
        clear_active_layer_with_history(&mut self.doc, &mut self.history)
    }

    // --- Zero-copy Tile Sync Helpers ---

    /// Returns packed 8-element tuples:
    /// `[layer_uid, tx, ty, x, y, w, h, present]` (`present`: `1` = allocated, `0` = freed).
    pub fn drain_dirty_tiles(&mut self) -> Vec<i32> {
        let mut out = Vec::new();
        for layer in &mut self.doc.layers {
            let uid = layer.uid as i32;
            for (coord, rect, present) in layer.tiles.take_dirty_with_presence() {
                out.push(uid);
                out.push(coord.tx);
                out.push(coord.ty);
                out.push(rect.x as i32);
                out.push(rect.y as i32);
                out.push(rect.width as i32);
                out.push(rect.height as i32);
                out.push(if present { 1 } else { 0 });
            }
        }
        out
    }

    /// Returns flat `[tx0, ty0, tx1, ty1, ...]` of allocated tiles intersecting the given range.
    pub fn allocated_tiles_in_range(
        &self,
        layer_idx: usize,
        min_tx: i32,
        max_tx: i32,
        min_ty: i32,
        max_ty: i32,
    ) -> Vec<i32> {
        let Some(layer) = self.doc.layers.get(layer_idx) else {
            return Vec::new();
        };
        let coords = layer.tiles.allocated_in_range(min_tx, max_tx, min_ty, max_ty);
        let mut out = Vec::with_capacity(coords.len() * 2);
        for c in coords {
            out.push(c.tx);
            out.push(c.ty);
        }
        out
    }

    pub fn tile_ptr(&self, layer_idx: usize, tx: i32, ty: i32) -> usize {
        let Some(layer) = self.doc.layers.get(layer_idx) else {
            return 0;
        };
        let coord = TileCoord::new(tx, ty);
        layer
            .tiles
            .get(&coord)
            .map(|tile| tile.as_ptr() as usize)
            .unwrap_or(0)
    }

    pub fn tile_ptr_by_uid(&self, layer_uid: u32, tx: i32, ty: i32) -> usize {
        let Some(layer) = self.doc.find_layer_by_uid(layer_uid) else {
            return 0;
        };
        let coord = TileCoord::new(tx, ty);
        layer
            .tiles
            .get(&coord)
            .map(|tile| tile.as_ptr() as usize)
            .unwrap_or(0)
    }
}
