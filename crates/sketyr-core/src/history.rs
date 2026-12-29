use std::collections::VecDeque;

use crate::compositor::merge_layer_down_tiles;
use crate::document::{Document, Layer, LayerKind};
use crate::tiles::{DirtyRect, Tile, TileCoord, TILE_SIZE};

pub const DEFAULT_HISTORY_MAX_BYTES: usize = 128 * 1024 * 1024;
pub const DEFAULT_HISTORY_MAX_ENTRIES: usize = 100;

/// Extracts a packed RGBA8 sub-rectangle from a `512×512` tile.
pub fn extract_tile_rect(tile: &Tile, rect: DirtyRect) -> Vec<u8> {
    let w = rect.width as usize;
    let h = rect.height as usize;
    let mut out = vec![0u8; w * h * 4];
    let src = tile.as_slice();
    let start_x = rect.x as usize;
    let start_y = rect.y as usize;
    let row_bytes = w * 4;

    for row in 0..h {
        let src_offset = ((start_y + row) * TILE_SIZE + start_x) * 4;
        let dst_offset = row * row_bytes;
        out[dst_offset..dst_offset + row_bytes]
            .copy_from_slice(&src[src_offset..src_offset + row_bytes]);
    }
    out
}

/// Copies a packed RGBA8 sub-rectangle into a `512×512` tile.
pub fn apply_tile_rect(tile: &mut Tile, rect: DirtyRect, rgba: &[u8]) {
    let w = rect.width as usize;
    let h = rect.height as usize;
    let row_bytes = w * 4;
    debug_assert_eq!(rgba.len(), row_bytes * h);

    let dst = tile.as_mut_slice();
    let start_x = rect.x as usize;
    let start_y = rect.y as usize;

    for row in 0..h {
        let src_offset = row * row_bytes;
        let dst_offset = ((start_y + row) * TILE_SIZE + start_x) * 4;
        dst[dst_offset..dst_offset + row_bytes]
            .copy_from_slice(&rgba[src_offset..src_offset + row_bytes]);
    }
}

/// Compact undo/redo delta for a single tile sub-rectangle, keyed by stable `layer_id`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TilePatch {
    pub layer_id: String,
    pub coord: TileCoord,
    pub rect: DirtyRect,
    pub existed_before: bool,
    pub existed_after: bool,
    pub before_rgba: Vec<u8>,
    pub after_rgba: Vec<u8>,
}

impl TilePatch {
    pub fn byte_size(&self) -> usize {
        self.layer_id.len()
            + self.before_rgba.len()
            + self.after_rgba.len()
            + std::mem::size_of::<Self>()
    }

    fn apply_state(&self, doc: &mut Document, use_after: bool) {
        let Some(layer_idx) = doc.find_layer_index_by_id(&self.layer_id) else {
            return;
        };
        let layer = &mut doc.layers[layer_idx];
        let existed = if use_after {
            self.existed_after
        } else {
            self.existed_before
        };

        if !existed {
            let is_full = self.rect.x == 0
                && self.rect.y == 0
                && self.rect.width == TILE_SIZE as u32
                && self.rect.height == TILE_SIZE as u32;
            if is_full {
                layer.tiles.remove_tile(self.coord);
            } else if let Some(tile) = layer.tiles.get_mut(&self.coord) {
                tile.fill_rect(
                    self.rect.x,
                    self.rect.y,
                    self.rect.width,
                    self.rect.height,
                    [0, 0, 0, 0],
                );
                layer.tiles.mark_dirty(self.coord, self.rect);
                layer.tiles.prune_if_empty(self.coord);
            }
            return;
        }

        let data = if use_after {
            &self.after_rgba
        } else {
            &self.before_rgba
        };
        let tile = layer.tiles.get_or_insert_mut(self.coord);
        apply_tile_rect(tile, self.rect, data);
        layer.tiles.mark_dirty(self.coord, self.rect);
        layer.tiles.prune_if_empty(self.coord);
    }
}

fn layer_byte_size(layer: &Layer) -> usize {
    layer.tiles.tile_count() * TILE_SIZE * TILE_SIZE * 4 + std::mem::size_of::<Layer>()
}

/// Unified undo/redo action covering both pixel edits and structural layer operations.
#[derive(Debug, Clone)]
pub enum HistoryAction {
    TilePatches(Vec<TilePatch>),
    AddLayer {
        index: usize,
        layer: Layer,
        prev_active: usize,
    },
    DeleteLayer {
        index: usize,
        layer: Layer,
        prev_active: usize,
    },
    ReorderLayer {
        from: usize,
        to: usize,
        prev_active: usize,
        prev_clip_flags: Vec<bool>,
    },
    MergeDown {
        upper_index: usize,
        upper_layer: Layer,
        lower_patches: Vec<TilePatch>,
        prev_active: usize,
    },
}

impl HistoryAction {
    pub fn byte_size(&self) -> usize {
        match self {
            Self::TilePatches(patches) => patches.iter().map(TilePatch::byte_size).sum(),
            Self::AddLayer { layer, .. } | Self::DeleteLayer { layer, .. } => {
                layer_byte_size(layer)
            }
            Self::ReorderLayer {
                prev_clip_flags, ..
            } => prev_clip_flags.len() + 64,
            Self::MergeDown {
                upper_layer,
                lower_patches,
                ..
            } => {
                layer_byte_size(upper_layer)
                    + lower_patches.iter().map(TilePatch::byte_size).sum::<usize>()
            }
        }
    }

    pub fn is_empty(&self) -> bool {
        matches!(self, Self::TilePatches(patches) if patches.is_empty())
    }

    fn apply_undo(&self, doc: &mut Document) {
        match self {
            Self::TilePatches(patches) => {
                for patch in patches.iter().rev() {
                    patch.apply_state(doc, false);
                }
            }
            Self::AddLayer {
                index, prev_active, ..
            } => {
                if *index < doc.layers.len() && doc.layers.len() > 1 {
                    doc.layers.remove(*index);
                }
                if !doc.layers.is_empty() {
                    doc.active_layer_index = (*prev_active).min(doc.layers.len() - 1);
                }
            }
            Self::DeleteLayer {
                index,
                layer,
                prev_active,
            } => {
                let insert_at = (*index).min(doc.layers.len());
                doc.layers.insert(insert_at, layer.clone());
                doc.active_layer_index = (*prev_active).min(doc.layers.len() - 1);
            }
            Self::ReorderLayer {
                from,
                to,
                prev_active,
                prev_clip_flags,
            } => {
                if *to < doc.layers.len() && *from < doc.layers.len() {
                    let moved = doc.layers.remove(*to);
                    doc.layers.insert(*from, moved);
                }
                for (layer, &clip) in doc.layers.iter_mut().zip(prev_clip_flags.iter()) {
                    layer.clipping_mask = clip;
                }
                if !doc.layers.is_empty() {
                    doc.active_layer_index = (*prev_active).min(doc.layers.len() - 1);
                }
            }
            Self::MergeDown {
                upper_index,
                upper_layer,
                lower_patches,
                prev_active,
            } => {
                for patch in lower_patches.iter().rev() {
                    patch.apply_state(doc, false);
                }
                let insert_at = (*upper_index).min(doc.layers.len());
                doc.layers.insert(insert_at, upper_layer.clone());
                doc.active_layer_index = (*prev_active).min(doc.layers.len() - 1);
            }
        }
    }

    fn apply_redo(&self, doc: &mut Document) {
        match self {
            Self::TilePatches(patches) => {
                for patch in patches {
                    patch.apply_state(doc, true);
                }
            }
            Self::AddLayer { index, layer, .. } => {
                let insert_at = (*index).min(doc.layers.len());
                doc.layers.insert(insert_at, layer.clone());
                doc.active_layer_index = insert_at;
            }
            Self::DeleteLayer { index, .. } => {
                if *index < doc.layers.len() && doc.layers.len() > 1 {
                    doc.layers.remove(*index);
                }
                if !doc.layers.is_empty() {
                    doc.layers[0].clipping_mask = false;
                    doc.active_layer_index = (*index).min(doc.layers.len() - 1);
                }
            }
            Self::ReorderLayer { from, to, .. } => {
                if *from < doc.layers.len() && *to < doc.layers.len() {
                    let moved = doc.layers.remove(*from);
                    doc.layers.insert(*to, moved);
                }
                if !doc.layers.is_empty() {
                    doc.layers[0].clipping_mask = false;
                    doc.active_layer_index = (*to).min(doc.layers.len() - 1);
                }
            }
            Self::MergeDown {
                upper_index,
                lower_patches,
                ..
            } => {
                if *upper_index > 0 && *upper_index < doc.layers.len() {
                    doc.layers.remove(*upper_index);
                }
                for patch in lower_patches {
                    patch.apply_state(doc, true);
                }
                if !doc.layers.is_empty() {
                    doc.active_layer_index = upper_index.saturating_sub(1).min(doc.layers.len() - 1);
                }
            }
        }
    }
}

/// Atomic history entry covering one user action.
#[derive(Debug, Clone)]
pub struct HistoryEntry {
    pub label: String,
    pub action: HistoryAction,
}

impl HistoryEntry {
    pub fn new(label: impl Into<String>, patches: Vec<TilePatch>) -> Self {
        Self {
            label: label.into(),
            action: HistoryAction::TilePatches(patches),
        }
    }

    pub fn from_action(label: impl Into<String>, action: HistoryAction) -> Self {
        Self {
            label: label.into(),
            action,
        }
    }

    pub fn byte_size(&self) -> usize {
        self.label.len() + self.action.byte_size()
    }
}

/// Bounded undo/redo stack tracking memory usage.
#[derive(Debug, Clone)]
pub struct HistoryStack {
    undo_stack: VecDeque<HistoryEntry>,
    redo_stack: VecDeque<HistoryEntry>,
    max_bytes: usize,
    max_entries: usize,
    total_bytes: usize,
}

impl Default for HistoryStack {
    fn default() -> Self {
        Self::new(DEFAULT_HISTORY_MAX_BYTES, DEFAULT_HISTORY_MAX_ENTRIES)
    }
}

impl HistoryStack {
    pub fn new(max_bytes: usize, max_entries: usize) -> Self {
        Self {
            undo_stack: VecDeque::new(),
            redo_stack: VecDeque::new(),
            max_bytes: max_bytes.max(1024),
            max_entries: max_entries.max(1),
            total_bytes: 0,
        }
    }

    pub fn push(&mut self, entry: HistoryEntry) {
        if entry.action.is_empty() {
            return;
        }
        // Clear redo branch.
        for dropped in self.redo_stack.drain(..) {
            self.total_bytes = self.total_bytes.saturating_sub(dropped.byte_size());
        }
        self.total_bytes = self.total_bytes.saturating_add(entry.byte_size());
        self.undo_stack.push_back(entry);

        // Trim oldest undo entries while keeping at least 1 entry.
        while self.undo_stack.len() > 1
            && (self.undo_stack.len() > self.max_entries || self.total_bytes > self.max_bytes)
        {
            if let Some(oldest) = self.undo_stack.pop_front() {
                self.total_bytes = self.total_bytes.saturating_sub(oldest.byte_size());
            }
        }
    }

    pub fn undo(&mut self, doc: &mut Document) -> bool {
        let Some(entry) = self.undo_stack.pop_back() else {
            return false;
        };
        entry.action.apply_undo(doc);
        self.redo_stack.push_back(entry);
        true
    }

    pub fn redo(&mut self, doc: &mut Document) -> bool {
        let Some(entry) = self.redo_stack.pop_back() else {
            return false;
        };
        entry.action.apply_redo(doc);
        self.undo_stack.push_back(entry);
        true
    }

    pub fn can_undo(&self) -> bool {
        !self.undo_stack.is_empty()
    }

    pub fn can_redo(&self) -> bool {
        !self.redo_stack.is_empty()
    }

    pub fn undo_count(&self) -> usize {
        self.undo_stack.len()
    }

    pub fn redo_count(&self) -> usize {
        self.redo_stack.len()
    }

    pub fn memory_bytes(&self) -> usize {
        self.total_bytes
    }

    pub fn clear(&mut self) {
        self.undo_stack.clear();
        self.redo_stack.clear();
        self.total_bytes = 0;
    }
}

/// Clears all tiles on the active raster layer and records a reversible history entry.
pub fn clear_active_layer_with_history(doc: &mut Document, history: &mut HistoryStack) -> bool {
    let layer_index = doc.active_layer_index;
    let Some(layer) = doc.layers.get_mut(layer_index) else {
        return false;
    };
    if layer.locked || !matches!(layer.kind, LayerKind::Raster { .. }) {
        return false;
    }
    let coords = layer.tiles.coords();
    if coords.is_empty() {
        return false;
    }

    let full = DirtyRect::full();
    let layer_id = layer.id.clone();
    let mut patches = Vec::with_capacity(coords.len());
    for coord in coords {
        if let Some(tile) = layer.tiles.get(&coord) {
            patches.push(TilePatch {
                layer_id: layer_id.clone(),
                coord,
                rect: full,
                existed_before: true,
                existed_after: false,
                before_rgba: extract_tile_rect(tile, full),
                after_rgba: Vec::new(),
            });
        }
    }
    layer.tiles.clear_with_dirty();
    history.push(HistoryEntry::new("Limpiar capa", patches));
    true
}

pub fn add_layer_with_history(
    doc: &mut Document,
    history: &mut HistoryStack,
    name: &str,
) -> usize {
    let prev_active = doc.active_layer_index;
    let (uid, id) = doc.alloc_layer_identity();
    let label = if name.trim().is_empty() {
        format!("Capa {}", doc.layers.len() + 1)
    } else {
        name.trim().to_string()
    };
    let layer = Layer::new_raster_with_uid(uid, id, label);
    let insert_at = (prev_active + 1).min(doc.layers.len());
    doc.layers.insert(insert_at, layer.clone());
    doc.active_layer_index = insert_at;
    history.push(HistoryEntry::from_action(
        "Añadir capa",
        HistoryAction::AddLayer {
            index: insert_at,
            layer,
            prev_active,
        },
    ));
    insert_at
}

pub fn duplicate_layer_with_history(
    doc: &mut Document,
    history: &mut HistoryStack,
    index: usize,
) -> Option<usize> {
    let src = doc.layers.get(index)?.clone();
    let prev_active = doc.active_layer_index;
    let (uid, id) = doc.alloc_layer_identity();
    let mut copy = src;
    copy.uid = uid;
    copy.id = id;
    copy.name = format!("{} (copia)", copy.name);

    let insert_at = index + 1;
    doc.layers.insert(insert_at, copy.clone());
    doc.active_layer_index = insert_at;
    history.push(HistoryEntry::from_action(
        "Duplicar capa",
        HistoryAction::AddLayer {
            index: insert_at,
            layer: copy,
            prev_active,
        },
    ));
    Some(insert_at)
}

pub fn delete_layer_with_history(
    doc: &mut Document,
    history: &mut HistoryStack,
    index: usize,
) -> bool {
    if doc.layers.len() <= 1 || index >= doc.layers.len() {
        return false;
    }
    let prev_active = doc.active_layer_index;
    let removed = doc.layers.remove(index);
    doc.layers[0].clipping_mask = false;
    doc.active_layer_index = index.min(doc.layers.len() - 1);
    history.push(HistoryEntry::from_action(
        "Eliminar capa",
        HistoryAction::DeleteLayer {
            index,
            layer: removed,
            prev_active,
        },
    ));
    true
}

pub fn reorder_layer_with_history(
    doc: &mut Document,
    history: &mut HistoryStack,
    from: usize,
    to: usize,
) -> bool {
    if from >= doc.layers.len() || to >= doc.layers.len() || from == to {
        return false;
    }
    let prev_active = doc.active_layer_index;
    let prev_clip_flags: Vec<bool> = doc.layers.iter().map(|l| l.clipping_mask).collect();
    let moved = doc.layers.remove(from);
    doc.layers.insert(to, moved);
    doc.layers[0].clipping_mask = false;
    doc.active_layer_index = to;
    history.push(HistoryEntry::from_action(
        "Reordenar capa",
        HistoryAction::ReorderLayer {
            from,
            to,
            prev_active,
            prev_clip_flags,
        },
    ));
    true
}

pub fn merge_down_with_history(
    doc: &mut Document,
    history: &mut HistoryStack,
    upper_index: usize,
) -> bool {
    if upper_index == 0 || upper_index >= doc.layers.len() {
        return false;
    }
    let prev_active = doc.active_layer_index;
    let upper_layer = doc.layers.remove(upper_index);
    let lower_index = upper_index - 1;
    let lower_patches = merge_layer_down_tiles(&mut doc.layers[lower_index], &upper_layer);
    doc.active_layer_index = lower_index;
    history.push(HistoryEntry::from_action(
        "Combinar hacia abajo",
        HistoryAction::MergeDown {
            upper_index,
            upper_layer,
            lower_patches,
            prev_active,
        },
    ));
    true
}
