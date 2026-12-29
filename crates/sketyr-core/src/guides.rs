use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HorizontalGuide {
    pub id: String,
    pub y: f32,
    pub label: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HeadRuler {
    pub id: String,
    pub x: f32,
    pub top_y: f32,
    pub bottom_y: f32,
    pub heads: u32,
    pub label: String,
}

/// Proportion / turnaround guides stored in the document (PRD RF-08).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GuidesConfig {
    pub visible: bool,
    pub horizontal_lines: Vec<HorizontalGuide>,
    pub head_rulers: Vec<HeadRuler>,
    #[serde(skip)]
    next_id: u64,
}

impl Default for GuidesConfig {
    fn default() -> Self {
        Self {
            visible: true,
            horizontal_lines: Vec::new(),
            head_rulers: Vec::new(),
            next_id: 1,
        }
    }
}

impl GuidesConfig {
    fn alloc_id(&mut self, prefix: &str) -> String {
        let id = format!("{prefix}_{}", self.next_id);
        self.next_id = self.next_id.wrapping_add(1);
        id
    }

    pub fn add_horizontal(&mut self, y: f32, label: impl Into<String>) -> String {
        let id = self.alloc_id("gl");
        let clean_y = if y.is_finite() { y } else { 0.0 };
        self.horizontal_lines.push(HorizontalGuide {
            id: id.clone(),
            y: clean_y,
            label: label.into(),
        });
        id
    }

    pub fn move_horizontal(&mut self, id: &str, y: f32) -> bool {
        if !y.is_finite() {
            return false;
        }
        if let Some(g) = self.horizontal_lines.iter_mut().find(|g| g.id == id) {
            g.y = y;
            return true;
        }
        false
    }

    pub fn rename_horizontal(&mut self, id: &str, label: impl Into<String>) -> bool {
        if let Some(g) = self.horizontal_lines.iter_mut().find(|g| g.id == id) {
            g.label = label.into();
            return true;
        }
        false
    }

    pub fn remove_horizontal(&mut self, id: &str) -> bool {
        let before = self.horizontal_lines.len();
        self.horizontal_lines.retain(|g| g.id != id);
        self.horizontal_lines.len() != before
    }

    pub fn add_head_ruler(
        &mut self,
        x: f32,
        top_y: f32,
        bottom_y: f32,
        heads: u32,
        label: impl Into<String>,
    ) -> String {
        let id = self.alloc_id("hr");
        let clean_x = if x.is_finite() { x } else { 0.0 };
        let clean_top = if top_y.is_finite() { top_y } else { -280.0 };
        let mut clean_bottom = if bottom_y.is_finite() { bottom_y } else { 280.0 };
        if clean_bottom - clean_top < 20.0 {
            clean_bottom = clean_top + 20.0;
        }
        let clean_heads = heads.clamp(2, 12);
        self.head_rulers.push(HeadRuler {
            id: id.clone(),
            x: clean_x,
            top_y: clean_top,
            bottom_y: clean_bottom,
            heads: clean_heads,
            label: label.into(),
        });
        id
    }

    pub fn update_head_ruler(
        &mut self,
        id: &str,
        x: f32,
        top_y: f32,
        bottom_y: f32,
        heads: u32,
    ) -> bool {
        let Some(ruler) = self.head_rulers.iter_mut().find(|r| r.id == id) else {
            return false;
        };
        if x.is_finite() {
            ruler.x = x;
        }
        if top_y.is_finite() {
            ruler.top_y = top_y;
        }
        if bottom_y.is_finite() {
            ruler.bottom_y = bottom_y;
        }
        if ruler.bottom_y - ruler.top_y < 20.0 {
            ruler.bottom_y = ruler.top_y + 20.0;
        }
        ruler.heads = heads.clamp(2, 12);
        true
    }

    pub fn remove_head_ruler(&mut self, id: &str) -> bool {
        let before = self.head_rulers.len();
        self.head_rulers.retain(|r| r.id != id);
        self.head_rulers.len() != before
    }

    pub fn add_body_proportion_preset(&mut self, center_y: f32, total_height: f32) {
        let h = total_height.max(140.0);
        let top = center_y - h * 0.5;
        let head = h / 7.0;
        self.add_horizontal(top, "Coronilla");
        self.add_horizontal(top + head, "Barbilla");
        self.add_horizontal(top + head * 1.35, "Hombros");
        self.add_horizontal(top + head * 2.85, "Cintura");
        self.add_horizontal(top + head * 3.65, "Cadera");
        self.add_horizontal(top + head * 5.2, "Rodillas");
        self.add_horizontal(top + h, "Suelo");
    }

    pub fn clear(&mut self) {
        self.horizontal_lines.clear();
        self.head_rulers.clear();
    }
}
