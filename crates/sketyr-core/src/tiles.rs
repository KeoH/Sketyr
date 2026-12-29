use std::collections::HashMap;

use serde::{Deserialize, Serialize};

/// Width and height of a single square canvas tile in pixels.
pub const TILE_SIZE: usize = 512;
/// Byte size of a single RGBA8 premultiplied tile buffer (512 * 512 * 4 = 1 MiB).
pub const TILE_BYTES: usize = TILE_SIZE * TILE_SIZE * 4;

/// Discrete tile coordinate in the infinite 2D canvas.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize, Deserialize)]
pub struct TileCoord {
    pub tx: i32,
    pub ty: i32,
}

impl TileCoord {
    pub const fn new(tx: i32, ty: i32) -> Self {
        Self { tx, ty }
    }
}

/// Converts a continuous world coordinate into its containing tile coordinate
/// and local pixel offsets `(lx, ly)` within `[0, TILE_SIZE)`.
///
/// Uses Euclidean division so negative coordinates map cleanly
/// (e.g. `-0.1` -> `tx = -1, lx = 511`).
pub fn world_to_tile(world_x: f32, world_y: f32) -> (TileCoord, u32, u32) {
    let size = TILE_SIZE as i32;
    let ix = world_x.floor() as i32;
    let iy = world_y.floor() as i32;
    let tx = ix.div_euclid(size);
    let ty = iy.div_euclid(size);
    let lx = ix.rem_euclid(size) as u32;
    let ly = iy.rem_euclid(size) as u32;
    (TileCoord::new(tx, ty), lx, ly)
}

/// Returns the world-space integer origin (top-left pixel) of a tile.
pub const fn tile_to_world_origin(coord: TileCoord) -> (i32, i32) {
    let size = TILE_SIZE as i32;
    (coord.tx * size, coord.ty * size)
}

/// Inclusive range of tile coordinates intersecting a region (e.g. viewport frustum).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TileRange {
    pub min_tx: i32,
    pub max_tx: i32,
    pub min_ty: i32,
    pub max_ty: i32,
}

impl TileRange {
    pub const fn width(&self) -> u64 {
        let diff = self.max_tx as i64 - self.min_tx as i64 + 1;
        if diff > 0 { diff as u64 } else { 0 }
    }

    pub const fn height(&self) -> u64 {
        let diff = self.max_ty as i64 - self.min_ty as i64 + 1;
        if diff > 0 { diff as u64 } else { 0 }
    }

    pub const fn count(&self) -> u64 {
        self.width() * self.height()
    }
}

/// Sub-rectangle inside a tile that needs to be uploaded to GPU memory.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct DirtyRect {
    pub x: u32,
    pub y: u32,
    pub width: u32,
    pub height: u32,
}

impl DirtyRect {
    pub const fn from_pixel(x: u32, y: u32) -> Self {
        Self {
            x,
            y,
            width: 1,
            height: 1,
        }
    }

    pub const fn full() -> Self {
        Self {
            x: 0,
            y: 0,
            width: TILE_SIZE as u32,
            height: TILE_SIZE as u32,
        }
    }

    pub fn union(self, other: Self) -> Self {
        let min_x = self.x.min(other.x);
        let min_y = self.y.min(other.y);
        let max_x = (self.x + self.width).max(other.x + other.width);
        let max_y = (self.y + self.height).max(other.y + other.height);
        Self {
            x: min_x,
            y: min_y,
            width: max_x - min_x,
            height: max_y - min_y,
        }
    }
}

/// Single `512×512` tile stored as premultiplied RGBA8 pixels.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Tile {
    data: Vec<u8>,
}

impl Tile {
    pub fn new_empty() -> Self {
        Self {
            data: vec![0u8; TILE_BYTES],
        }
    }

    pub fn as_slice(&self) -> &[u8] {
        &self.data
    }

    pub fn as_mut_slice(&mut self) -> &mut [u8] {
        &mut self.data
    }

    pub fn as_ptr(&self) -> *const u8 {
        self.data.as_ptr()
    }

    pub const fn byte_len(&self) -> usize {
        TILE_BYTES
    }

    pub fn get_pixel(&self, x: u32, y: u32) -> [u8; 4] {
        debug_assert!((x as usize) < TILE_SIZE && (y as usize) < TILE_SIZE);
        let idx = ((y as usize) * TILE_SIZE + (x as usize)) * 4;
        [
            self.data[idx],
            self.data[idx + 1],
            self.data[idx + 2],
            self.data[idx + 3],
        ]
    }

    pub fn set_pixel(&mut self, x: u32, y: u32, rgba: [u8; 4]) {
        debug_assert!((x as usize) < TILE_SIZE && (y as usize) < TILE_SIZE);
        let idx = ((y as usize) * TILE_SIZE + (x as usize)) * 4;
        self.data[idx..idx + 4].copy_from_slice(&rgba);
    }

    pub fn fill_rect(&mut self, x: u32, y: u32, w: u32, h: u32, rgba: [u8; 4]) {
        let max_x = (x + w).min(TILE_SIZE as u32) as usize;
        let max_y = (y + h).min(TILE_SIZE as u32) as usize;
        let start_x = (x as usize).min(TILE_SIZE);
        let start_y = (y as usize).min(TILE_SIZE);
        for row in start_y..max_y {
            let row_base = row * TILE_SIZE * 4;
            for col in start_x..max_x {
                let idx = row_base + col * 4;
                self.data[idx..idx + 4].copy_from_slice(&rgba);
            }
        }
    }

    /// Returns true if every pixel in this tile has zero alpha.
    pub fn is_empty(&self) -> bool {
        self.data.chunks_exact(4).all(|px| px[3] == 0)
    }
}

/// Sparse storage of `512×512` tiles backing an infinite raster layer.
#[derive(Debug, Clone, Default)]
pub struct SparseTileMap {
    tiles: HashMap<TileCoord, Tile>,
    dirty: HashMap<TileCoord, DirtyRect>,
}

impl SparseTileMap {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn get(&self, coord: &TileCoord) -> Option<&Tile> {
        self.tiles.get(coord)
    }

    pub fn get_mut(&mut self, coord: &TileCoord) -> Option<&mut Tile> {
        self.tiles.get_mut(coord)
    }

    pub fn get_or_insert_mut(&mut self, coord: TileCoord) -> &mut Tile {
        self.tiles.entry(coord).or_insert_with(Tile::new_empty)
    }

    pub fn insert_tile(&mut self, coord: TileCoord, tile: Tile) {
        self.tiles.insert(coord, tile);
        self.mark_dirty(coord, DirtyRect::full());
    }

    pub fn remove_tile(&mut self, coord: TileCoord) -> bool {
        let removed = self.tiles.remove(&coord).is_some();
        if removed {
            self.mark_dirty(coord, DirtyRect::full());
        }
        removed
    }

    pub fn clear_with_dirty(&mut self) {
        let coords: Vec<TileCoord> = self.tiles.keys().copied().collect();
        self.tiles.clear();
        for coord in coords {
            self.mark_dirty(coord, DirtyRect::full());
        }
    }

    pub fn allocated_in_range(
        &self,
        min_tx: i32,
        max_tx: i32,
        min_ty: i32,
        max_ty: i32,
    ) -> Vec<TileCoord> {
        let mut out: Vec<TileCoord> = self
            .tiles
            .keys()
            .copied()
            .filter(|c| c.tx >= min_tx && c.tx <= max_tx && c.ty >= min_ty && c.ty <= max_ty)
            .collect();
        out.sort();
        out
    }

    pub fn take_dirty_with_presence(&mut self) -> Vec<(TileCoord, DirtyRect, bool)> {
        let mut out: Vec<(TileCoord, DirtyRect, bool)> = self
            .dirty
            .drain()
            .map(|(coord, rect)| {
                let present = self.tiles.contains_key(&coord);
                (coord, rect, present)
            })
            .collect();
        out.sort_by_key(|(coord, _, _)| *coord);
        out
    }

    pub fn mark_dirty(&mut self, coord: TileCoord, rect: DirtyRect) {
        self.dirty
            .entry(coord)
            .and_modify(|existing| *existing = existing.union(rect))
            .or_insert(rect);
    }

    /// Writes a premultiplied RGBA8 pixel at integer world coordinates `(wx, wy)`
    /// and marks the affected tile pixel as dirty.
    pub fn set_pixel_world(&mut self, wx: i32, wy: i32, rgba: [u8; 4]) {
        let size = TILE_SIZE as i32;
        let coord = TileCoord::new(wx.div_euclid(size), wy.div_euclid(size));
        let lx = wx.rem_euclid(size) as u32;
        let ly = wy.rem_euclid(size) as u32;

        if rgba[3] == 0 && !self.tiles.contains_key(&coord) {
            return;
        }

        let tile = self.get_or_insert_mut(coord);
        tile.set_pixel(lx, ly, rgba);
        self.mark_dirty(coord, DirtyRect::from_pixel(lx, ly));
    }

    pub fn get_pixel_world(&self, wx: i32, wy: i32) -> [u8; 4] {
        let size = TILE_SIZE as i32;
        let coord = TileCoord::new(wx.div_euclid(size), wy.div_euclid(size));
        let lx = wx.rem_euclid(size) as u32;
        let ly = wy.rem_euclid(size) as u32;
        self.tiles
            .get(&coord)
            .map(|t| t.get_pixel(lx, ly))
            .unwrap_or([0, 0, 0, 0])
    }

    /// Removes the tile if it exists and is completely transparent.
    /// Returns `true` if the tile was freed.
    pub fn prune_if_empty(&mut self, coord: TileCoord) -> bool {
        let is_empty = self
            .tiles
            .get(&coord)
            .map(Tile::is_empty)
            .unwrap_or(false);
        if is_empty {
            self.tiles.remove(&coord);
            self.mark_dirty(coord, DirtyRect::full());
            return true;
        }
        false
    }

    /// Scans all allocated tiles and frees every completely transparent tile.
    pub fn prune_all_empty(&mut self) -> usize {
        let empty_coords: Vec<TileCoord> = self
            .tiles
            .iter()
            .filter_map(|(coord, tile)| tile.is_empty().then_some(*coord))
            .collect();
        let removed = empty_coords.len();
        for coord in empty_coords {
            self.tiles.remove(&coord);
            self.mark_dirty(coord, DirtyRect::full());
        }
        removed
    }

    pub fn tile_count(&self) -> usize {
        self.tiles.len()
    }

    pub fn coords(&self) -> Vec<TileCoord> {
        let mut out: Vec<TileCoord> = self.tiles.keys().copied().collect();
        out.sort();
        out
    }

    pub fn take_dirty(&mut self) -> Vec<(TileCoord, DirtyRect)> {
        let mut out: Vec<(TileCoord, DirtyRect)> = self.dirty.drain().collect();
        out.sort_by_key(|(coord, _)| *coord);
        out
    }

    /// Returns world-space bounds `(min_x, min_y, max_x, max_y)` enclosing all allocated tiles.
    pub fn world_bounds(&self) -> Option<(i32, i32, i32, i32)> {
        let mut iter = self.tiles.keys();
        let first = iter.next()?;
        let (mut min_tx, mut max_tx) = (first.tx, first.tx);
        let (mut min_ty, mut max_ty) = (first.ty, first.ty);
        for coord in iter {
            min_tx = min_tx.min(coord.tx);
            max_tx = max_tx.max(coord.tx);
            min_ty = min_ty.min(coord.ty);
            max_ty = max_ty.max(coord.ty);
        }
        let size = TILE_SIZE as i32;
        Some((
            min_tx * size,
            min_ty * size,
            (max_tx + 1) * size,
            (max_ty + 1) * size,
        ))
    }
}
