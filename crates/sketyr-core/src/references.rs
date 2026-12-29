use serde::{Deserialize, Serialize};

/// Floating reference image metadata (PureRef-style) embedded in the document (PRD RF-11).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReferenceImage {
    pub id: String,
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
pub struct ReferencesConfig {
    pub visible: bool,
    pub above_layers: bool,
    pub items: Vec<ReferenceImage>,
    #[serde(skip)]
    next_id: u64,
}

impl Default for ReferencesConfig {
    fn default() -> Self {
        Self {
            visible: true,
            above_layers: true,
            items: Vec::new(),
            next_id: 1,
        }
    }
}

impl ReferencesConfig {
    fn alloc_id(&mut self) -> String {
        let id = format!("ref_{}", self.next_id);
        self.next_id = self.next_id.wrapping_add(1);
        id
    }

    pub fn add(
        &mut self,
        label: impl Into<String>,
        mime: impl Into<String>,
        width: u32,
        height: u32,
        x: f32,
        y: f32,
    ) -> String {
        let id = self.alloc_id();
        let clean_x = if x.is_finite() { x } else { 0.0 };
        let clean_y = if y.is_finite() { y } else { 0.0 };
        let w = width.max(1);
        let h = height.max(1);
        // Scale oversized imports down gracefully so they fit comfortably beside sketches.
        let max_dim = w.max(h) as f32;
        let initial_scale = if max_dim > 640.0 { 640.0 / max_dim } else { 1.0 };

        self.items.push(ReferenceImage {
            id: id.clone(),
            label: label.into(),
            mime: mime.into(),
            width: w,
            height: h,
            x: clean_x,
            y: clean_y,
            scale: initial_scale,
            rotation_rad: 0.0,
            flip_x: false,
            opacity: 0.9,
            locked: false,
            visible: true,
        });
        id
    }

    pub fn update_transform(
        &mut self,
        id: &str,
        x: f32,
        y: f32,
        scale: f32,
        rotation_rad: f32,
        flip_x: bool,
    ) -> bool {
        let Some(item) = self.items.iter_mut().find(|r| r.id == id) else {
            return false;
        };
        if item.locked {
            return false;
        }
        if x.is_finite() {
            item.x = x;
        }
        if y.is_finite() {
            item.y = y;
        }
        if scale.is_finite() {
            item.scale = scale.clamp(0.05, 16.0);
        }
        if rotation_rad.is_finite() {
            item.rotation_rad = rotation_rad;
        }
        item.flip_x = flip_x;
        true
    }

    pub fn set_opacity(&mut self, id: &str, opacity: f32) -> bool {
        if !opacity.is_finite() {
            return false;
        }
        if let Some(item) = self.items.iter_mut().find(|r| r.id == id) {
            item.opacity = opacity.clamp(0.05, 1.0);
            return true;
        }
        false
    }

    pub fn set_flip_x(&mut self, id: &str, flip_x: bool) -> bool {
        if let Some(item) = self.items.iter_mut().find(|r| r.id == id) {
            item.flip_x = flip_x;
            return true;
        }
        false
    }

    pub fn set_locked(&mut self, id: &str, locked: bool) -> bool {
        if let Some(item) = self.items.iter_mut().find(|r| r.id == id) {
            item.locked = locked;
            return true;
        }
        false
    }

    pub fn set_visible(&mut self, id: &str, visible: bool) -> bool {
        if let Some(item) = self.items.iter_mut().find(|r| r.id == id) {
            item.visible = visible;
            return true;
        }
        false
    }

    pub fn remove(&mut self, id: &str) -> bool {
        let before = self.items.len();
        self.items.retain(|r| r.id != id);
        self.items.len() != before
    }

    pub fn clear(&mut self) {
        self.items.clear();
    }
}
