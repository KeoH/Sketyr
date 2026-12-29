pub mod brush;
pub mod camera;
pub mod compositor;
pub mod document;
pub mod export;
pub mod format;
pub mod guides;
pub mod history;
pub mod lasso;
pub mod references;
pub mod symmetry;
pub mod tiles;
pub mod transform;

pub use brush::{
    builtin_presets, eval_linear_curve, sample_grain, BrushCategory, BrushColor, BrushDynamics,
    BrushGrainParams, BrushPreset, BrushScatterParams, BrushStrokeParams, BrushTipParams,
    BrushTool, PointerKind, StrokeEngine, StrokeInput, StrokeStabilizer, TipKind,
    BRUSH_SCHEMA_VERSION, BUILTIN_GRAINS,
};
pub use camera::{Camera, WorldRect, MAX_ZOOM, MIN_ZOOM};
pub use compositor::{
    apply_blue_pencil_tint, blend_channel, composite_pixel, composite_region,
    merge_layer_down_tiles, parse_hex_rgb_f32, resolve_clip_base_index,
};
pub use document::{
    BlendMode, BluePencilTint, Document, Layer, LayerKind, LayerMeta, PaperConfig, SCHEMA_VERSION,
};
pub use export::{
    decode_png_rgba, decode_tile_png, document_content_bounds, encode_rgba_png, encode_tile_png,
    export_layer_png, export_region_png, generate_preview_png, premul_to_straight_rgba,
    straight_to_premul_rgba, ContentBounds, ExportFrame,
};
pub use format::{read_sketyr_bytes, write_sketyr_bytes, FormatError, ProjectManifest};
pub use guides::{GuidesConfig, HeadRuler, HorizontalGuide};
pub use history::{
    add_layer_with_history, clear_active_layer_with_history, delete_layer_with_history,
    duplicate_layer_with_history, merge_down_with_history, reorder_layer_with_history,
    HistoryAction, HistoryEntry, HistoryStack, TilePatch, DEFAULT_HISTORY_MAX_BYTES,
    DEFAULT_HISTORY_MAX_ENTRIES,
};
pub use lasso::{apply_lasso_fill, point_in_polygon, scanline_intersections, LassoFillMode};
pub use references::{ReferenceImage, ReferencesConfig};
pub use symmetry::{SymmetryConfig, SymmetryInstance, SymmetryMode};
pub use tiles::{
    tile_to_world_origin, world_to_tile, DirtyRect, SparseTileMap, Tile, TileCoord, TileRange,
    TILE_BYTES, TILE_SIZE,
};
pub use transform::{FloatingSelection, FloatingSelectionInfo, TransformParams};

#[cfg(test)]
mod tests {
    use super::*;
    use std::f32::consts::{FRAC_PI_4, PI};

    fn assert_approx(a: f32, b: f32, eps: f32) {
        assert!(
            (a - b).abs() <= eps,
            "expected {a} ≈ {b} (diff = {}, eps = {eps})",
            (a - b).abs()
        );
    }

    #[test]
    fn world_to_tile_handles_zero_boundaries_and_negatives() {
        assert_eq!(world_to_tile(0.0, 0.0), (TileCoord::new(0, 0), 0, 0));
        assert_eq!(world_to_tile(511.9, 511.9), (TileCoord::new(0, 0), 511, 511));
        assert_eq!(world_to_tile(512.0, 0.0), (TileCoord::new(1, 0), 0, 0));
        assert_eq!(world_to_tile(-0.01, -0.01), (TileCoord::new(-1, -1), 511, 511));
        assert_eq!(world_to_tile(-1.0, -512.0), (TileCoord::new(-1, -1), 511, 0));
        assert_eq!(world_to_tile(-512.01, -513.0), (TileCoord::new(-2, -2), 511, 511));

        assert_eq!(tile_to_world_origin(TileCoord::new(-1, 2)), (-512, 1024));
    }

    #[test]
    fn sparse_tile_map_allocates_merges_dirty_and_prunes_empty() {
        let mut map = SparseTileMap::new();
        assert_eq!(map.tile_count(), 0);
        assert_eq!(map.world_bounds(), None);

        // Writing transparent pixel into unallocated tile must not allocate.
        map.set_pixel_world(-10, -10, [0, 0, 0, 0]);
        assert_eq!(map.tile_count(), 0);

        map.set_pixel_world(-1, -1, [255, 100, 50, 255]);
        map.set_pixel_world(-10, -5, [20, 30, 40, 200]);
        map.set_pixel_world(600, 10, [10, 20, 30, 255]);

        assert_eq!(map.tile_count(), 2);
        assert_eq!(map.get_pixel_world(-1, -1), [255, 100, 50, 255]);
        assert_eq!(map.world_bounds(), Some((-512, -512, 1024, 512)));

        let dirty = map.take_dirty();
        assert_eq!(dirty.len(), 2);
        assert_eq!(
            dirty[0],
            (
                TileCoord::new(-1, -1),
                DirtyRect {
                    x: 502,
                    y: 507,
                    width: 10,
                    height: 5
                }
            )
        );
        assert!(map.take_dirty().is_empty());

        // Erase pixels in (-1, -1) and verify automatic pruning.
        map.set_pixel_world(-1, -1, [0, 0, 0, 0]);
        assert!(!map.prune_if_empty(TileCoord::new(-1, -1)));
        map.set_pixel_world(-10, -5, [0, 0, 0, 0]);
        assert!(map.prune_if_empty(TileCoord::new(-1, -1)));
        assert_eq!(map.tile_count(), 1);
        assert_eq!(map.world_bounds(), Some((512, 0, 1024, 512)));
    }

    #[test]
    fn camera_round_trip_across_zoom_rotation_and_flip() {
        let vw = 1280.0;
        let vh = 720.0;
        let configs = [
            (0.0, 0.0, 1.0, 0.0, false),
            (120.5, -340.25, 2.5, FRAC_PI_4, false),
            (-980.0, 420.0, 0.25, -1.23, true),
            (50.0, -50.0, 8.0, PI * 0.9, true),
        ];
        let points = [(0.0, 0.0), (150.0, -220.0), (-640.5, 310.75)];

        for (px, py, zoom, rot, flip) in configs {
            let cam = Camera {
                pan_x: px,
                pan_y: py,
                zoom,
                rotation_rad: rot,
                flip_x: flip,
            };
            for (wx, wy) in points {
                let (sx, sy) = cam.world_to_screen(wx, wy, vw, vh);
                let (rw, ry) = cam.screen_to_world(sx, sy, vw, vh);
                assert_approx(rw, wx, 1e-2);
                assert_approx(ry, wy, 1e-2);
            }
        }
    }

    #[test]
    fn camera_zoom_keeps_cursor_world_point_invariant() {
        let vw = 1440.0;
        let vh = 900.0;
        let mut cam = Camera {
            pan_x: 42.0,
            pan_y: -88.0,
            zoom: 1.25,
            rotation_rad: 0.6,
            flip_x: true,
        };
        let sx = 910.0;
        let sy = 340.0;
        let before = cam.screen_to_world(sx, sy, vw, vh);
        cam.zoom_at_screen_point(2.4, sx, sy, vw, vh);
        let after = cam.screen_to_world(sx, sy, vw, vh);
        assert_approx(after.0, before.0, 1e-2);
        assert_approx(after.1, before.1, 1e-2);
    }

    #[test]
    fn camera_pan_tracks_pointer_under_rotation_and_flip() {
        let vw = 1000.0;
        let vh = 800.0;
        let mut cam = Camera {
            pan_x: 10.0,
            pan_y: 20.0,
            zoom: 1.75,
            rotation_rad: -0.95,
            flip_x: true,
        };
        let start = (300.0, 250.0);
        let dx = 140.0;
        let dy = -95.0;
        let world_grabbed = cam.screen_to_world(start.0, start.1, vw, vh);
        cam.pan_by_screen_delta(dx, dy);
        let moved_screen = cam.world_to_screen(world_grabbed.0, world_grabbed.1, vw, vh);
        assert_approx(moved_screen.0, start.0 + dx, 1e-2);
        assert_approx(moved_screen.1, start.1 + dy, 1e-2);
    }

    #[test]
    fn visible_tile_range_encloses_rotated_viewport_corners() {
        let vw = 1024.0;
        let vh = 1024.0;
        let cam = Camera {
            pan_x: 0.0,
            pan_y: 0.0,
            zoom: 1.0,
            rotation_rad: FRAC_PI_4,
            flip_x: false,
        };
        let range = cam.visible_tile_range(vw, vh);
        // Half-diagonal at 45° is ~724 px -> spans tiles -2..=1 on both axes.
        for (sx, sy) in [(0.0, 0.0), (vw, 0.0), (vw, vh), (0.0, vh)] {
            let (wx, wy) = cam.screen_to_world(sx, sy, vw, vh);
            let (coord, _, _) = world_to_tile(wx, wy);
            assert!(coord.tx >= range.min_tx && coord.tx <= range.max_tx);
            assert!(coord.ty >= range.min_ty && coord.ty <= range.max_ty);
        }
        assert_eq!(range, TileRange { min_tx: -2, max_tx: 1, min_ty: -2, max_ty: 1 });
        assert_eq!(range.count(), 16);
    }

    #[test]
    fn document_initializes_with_default_raster_layer() {
        let doc = Document::new("Personaje test");
        assert_eq!(doc.schema_version, SCHEMA_VERSION);
        assert_eq!(doc.layers.len(), 1);
        assert_eq!(doc.total_tile_count(), 0);
        assert_eq!(doc.brush_presets.len(), 8);
        assert_eq!(doc.paper.color, "#e8e4da");
        assert_eq!(doc.brush_color.to_hex(), "#000000");
        assert_eq!(doc.active_preset_id, "builtin.pencil.graphite");
        let serialized = serde_json::to_string(&doc.layers[0].kind).expect("serialize LayerKind");
        assert_eq!(serialized, r#"{"kind":"raster","alpha_lock":false}"#);
    }

    #[test]
    fn stabilizer_passthrough_and_smoothing_with_flush() {
        let start = StrokeInput {
            x: 10.0,
            y: 10.0,
            pressure: 0.5,
            tilt_x: 0.0,
            tilt_y: 0.0,
            timestamp_ms: 0.0,
            pointer_kind: PointerKind::Pen,
        };
        let mut passthrough = StrokeStabilizer::new(0.0, start);
        let next = StrokeInput { x: 25.0, y: 18.0, timestamp_ms: 10.0, ..start };
        assert_eq!(passthrough.push(next), Some(next));
        assert!(passthrough.flush().is_empty());

        let mut smooth = StrokeStabilizer::new(0.85, start);
        // Inside string deadzone (< 11.9 px) -> returns None
        let small = StrokeInput { x: 14.0, y: 12.0, timestamp_ms: 10.0, ..start };
        assert!(smooth.push(small).is_none());

        // Large noisy zig-zag gets damped
        let jump_up = StrokeInput { x: 60.0, y: 40.0, timestamp_ms: 20.0, ..start };
        let out_up = smooth.push(jump_up).expect("outside deadzone");
        assert!(out_up.x < jump_up.x && out_up.x > start.x);
        assert!(out_up.y < jump_up.y && out_up.y > start.y);

        let end = StrokeInput { x: 120.0, y: 50.0, timestamp_ms: 30.0, ..start };
        smooth.push(end);
        let flushed = smooth.flush();
        assert!(!flushed.is_empty());
        let last = flushed.last().copied().unwrap();
        assert_approx(last.x, end.x, 1e-3);
        assert_approx(last.y, end.y, 1e-3);
    }

    #[test]
    fn grain_samples_stay_normalized_and_differ_across_ids() {
        let fine = sample_grain("tooth_paper_fine", 42.3, -17.8, 1.0);
        let rough = sample_grain("tooth_paper_rough", 42.3, -17.8, 1.0);
        let canvas = sample_grain("charcoal_canvas", 42.3, -17.8, 1.0);
        let halftone = sample_grain("halftone_noise", 42.3, -17.8, 1.0);
        for v in [fine, rough, canvas, halftone] {
            assert!((0.0..=1.0).contains(&v), "grain out of range: {v}");
        }
        assert_eq!(sample_grain("tooth_paper_fine", 42.3, -17.8, 1.0), fine);
        assert!((fine - canvas).abs() > 1e-4 || (rough - halftone).abs() > 1e-4);
    }

    #[test]
    fn brush_arc_length_and_deterministic_scatter() {
        let mut doc_a = Document::new("A");
        let mut doc_b = Document::new("B");
        let mut eng_a = StrokeEngine::new();
        let mut eng_b = StrokeEngine::new();
        let mut hist_a = HistoryStack::default();
        let mut hist_b = HistoryStack::default();

        let preset = builtin_presets()
            .into_iter()
            .find(|p| p.id == "builtin.pencil.graphite")
            .unwrap();
        let color = BrushColor::rgba(230, 237, 243, 255);
        let p0 = StrokeInput {
            x: -10.0,
            y: -10.0,
            pressure: 0.8,
            tilt_x: 0.0,
            tilt_y: 0.0,
            timestamp_ms: 0.0,
            pointer_kind: PointerKind::Pen,
        };
        let p1 = StrokeInput { x: 40.0, y: 12.0, timestamp_ms: 40.0, ..p0 };

        assert!(eng_a.begin_stroke(&mut doc_a, preset.clone(), color, p0, 12345));
        eng_a.push_point(&mut doc_a, p1);
        assert!(eng_a.end_stroke(&mut doc_a, &mut hist_a));

        assert!(eng_b.begin_stroke(&mut doc_b, preset, color, p0, 12345));
        eng_b.push_point(&mut doc_b, p1);
        assert!(eng_b.end_stroke(&mut doc_b, &mut hist_b));

        // Same seed produces bit-identical tiles across negative & positive quadrants.
        let coords_a = doc_a.layers[0].tiles.coords();
        let coords_b = doc_b.layers[0].tiles.coords();
        assert_eq!(coords_a, coords_b);
        assert!(coords_a.contains(&TileCoord::new(-1, -1)));
        assert!(coords_a.contains(&TileCoord::new(0, 0)));
        for c in coords_a {
            assert_eq!(
                doc_a.layers[0].tiles.get(&c).unwrap().as_slice(),
                doc_b.layers[0].tiles.get(&c).unwrap().as_slice()
            );
        }
    }

    #[test]
    fn non_accumulating_marker_caps_single_stroke_alpha_and_alpha_lock_preserves_alpha() {
        let mut doc = Document::new("Marker");
        let mut engine = StrokeEngine::new();
        let mut history = HistoryStack::default();

        let marker = builtin_presets()
            .into_iter()
            .find(|p| p.id == "builtin.marker.chisel")
            .unwrap();
        let marker_opacity = marker.stroke.opacity;
        let max_expected_alpha = (marker_opacity * 255.0).round() as u8 + 1;

        let p0 = StrokeInput {
            x: 100.0,
            y: 100.0,
            pressure: 1.0,
            tilt_x: 0.0,
            tilt_y: 0.0,
            timestamp_ms: 0.0,
            pointer_kind: PointerKind::Pen,
        };
        assert!(engine.begin_stroke(&mut doc, marker, BrushColor::rgba(255, 80, 40, 255), p0, 7));
        // Scrub repeatedly over the exact same spot inside one stroke.
        for i in 1..=10 {
            let x = if i % 2 == 0 { 100.0 } else { 108.0 };
            engine.push_point(&mut doc, StrokeInput { x, timestamp_ms: (i * 8) as f64, ..p0 });
        }
        assert!(engine.end_stroke(&mut doc, &mut history));

        let px_before = doc.layers[0].tiles.get_pixel_world(100, 100);
        assert!(px_before[3] > 0);
        assert!(
            px_before[3] <= max_expected_alpha,
            "marker single-stroke alpha {} exceeded cap {}",
            px_before[3],
            max_expected_alpha
        );

        // Enable Alpha Lock and paint a different color across empty and painted pixels.
        doc.layers[0].kind = LayerKind::Raster { alpha_lock: true };
        let solid = builtin_presets()
            .into_iter()
            .find(|p| p.id == "builtin.mass.silhouette")
            .unwrap();
        assert!(engine.begin_stroke(&mut doc, solid, BrushColor::rgba(40, 180, 255, 255), p0, 8));
        assert!(engine.end_stroke(&mut doc, &mut history));

        let px_after = doc.layers[0].tiles.get_pixel_world(100, 100);
        assert_eq!(px_after[3], px_before[3], "alpha_lock must preserve alpha");
        assert!(px_after[2] > px_before[2], "alpha_lock must update RGB");
        assert_eq!(doc.layers[0].tiles.get_pixel_world(300, 300)[3], 0);
    }

    #[test]
    fn erasing_completely_prunes_empty_tile_and_reports_absent_dirty() {
        let mut doc = Document::new("Prune");
        let mut engine = StrokeEngine::new();
        let mut history = HistoryStack::default();

        let mass = builtin_presets()
            .into_iter()
            .find(|p| p.id == "builtin.mass.silhouette")
            .unwrap();
        let mut eraser = builtin_presets()
            .into_iter()
            .find(|p| p.id == "builtin.eraser.hard")
            .unwrap();
        eraser.stroke.size_px = 120.0;

        let p0 = StrokeInput {
            x: 120.0,
            y: 120.0,
            pressure: 1.0,
            tilt_x: 0.0,
            tilt_y: 0.0,
            timestamp_ms: 0.0,
            pointer_kind: PointerKind::Pen,
        };
        assert!(engine.begin_stroke(&mut doc, mass, BrushColor::rgba(255, 255, 255, 255), p0, 1));
        assert!(engine.end_stroke(&mut doc, &mut history));
        assert_eq!(doc.total_tile_count(), 1);
        let _ = doc.layers[0].tiles.take_dirty_with_presence();

        assert!(engine.begin_stroke(&mut doc, eraser, BrushColor::default(), p0, 2));
        assert!(engine.end_stroke(&mut doc, &mut history));
        assert_eq!(doc.total_tile_count(), 0);

        let dirty = doc.layers[0].tiles.take_dirty_with_presence();
        assert_eq!(dirty.len(), 1);
        assert_eq!(dirty[0].0, TileCoord::new(0, 0));
        assert!(!dirty[0].2, "pruned tile must report present=false");
    }

    #[test]
    fn undo_redo_preserves_exact_bytes_across_multiple_tiles() {
        let mut doc = Document::new("History");
        let mut engine = StrokeEngine::new();
        let mut history = HistoryStack::default();

        let mass = builtin_presets()
            .into_iter()
            .find(|p| p.id == "builtin.mass.silhouette")
            .unwrap();
        let eraser = builtin_presets()
            .into_iter()
            .find(|p| p.id == "builtin.eraser.hard")
            .unwrap();

        let snapshot = |d: &Document| -> Vec<(TileCoord, Vec<u8>)> {
            d.layers[0]
                .tiles
                .coords()
                .into_iter()
                .map(|c| (c, d.layers[0].tiles.get(&c).unwrap().as_slice().to_vec()))
                .collect()
        };

        let s0 = snapshot(&doc);

        // Stroke 1 across tile boundary (-1, -1) -> (0, 0)
        let a = StrokeInput {
            x: -16.0,
            y: -16.0,
            pressure: 1.0,
            tilt_x: 0.0,
            tilt_y: 0.0,
            timestamp_ms: 0.0,
            pointer_kind: PointerKind::Pen,
        };
        let b = StrokeInput { x: 24.0, y: 24.0, timestamp_ms: 30.0, ..a };
        engine.begin_stroke(&mut doc, mass.clone(), BrushColor::rgba(240, 120, 60, 255), a, 10);
        engine.push_point(&mut doc, b);
        engine.end_stroke(&mut doc, &mut history);
        let s1 = snapshot(&doc);

        // Stroke 2: erase part of the seam
        let e0 = StrokeInput { x: 0.0, y: 0.0, timestamp_ms: 50.0, ..a };
        engine.begin_stroke(&mut doc, eraser, BrushColor::default(), e0, 11);
        engine.end_stroke(&mut doc, &mut history);
        let s2 = snapshot(&doc);

        // Stroke 3: paint blue accent
        let c0 = StrokeInput { x: 10.0, y: -10.0, timestamp_ms: 80.0, ..a };
        engine.begin_stroke(&mut doc, mass, BrushColor::rgba(56, 189, 248, 255), c0, 12);
        engine.end_stroke(&mut doc, &mut history);
        let s3 = snapshot(&doc);

        assert_eq!(history.undo_count(), 3);
        assert!(history.undo(&mut doc));
        assert_eq!(snapshot(&doc), s2);
        assert!(history.undo(&mut doc));
        assert_eq!(snapshot(&doc), s1);
        assert!(history.undo(&mut doc));
        assert_eq!(snapshot(&doc), s0);
        assert!(!history.undo(&mut doc));

        assert!(history.redo(&mut doc));
        assert_eq!(snapshot(&doc), s1);
        assert!(history.redo(&mut doc));
        assert_eq!(snapshot(&doc), s2);
        assert!(history.redo(&mut doc));
        assert_eq!(snapshot(&doc), s3);
        assert!(!history.redo(&mut doc));
    }

    #[test]
    fn preset_json_round_trip_and_schema_validation() {
        for preset in builtin_presets() {
            let json = preset.to_json_pretty().expect("serialize preset");
            let parsed = BrushPreset::from_json(&json).expect("deserialize preset");
            assert_eq!(parsed.id, preset.id);
            assert_eq!(parsed.name, preset.name);
            assert_eq!(parsed.schema_version, BRUSH_SCHEMA_VERSION);
        }

        let bad_schema = r#"{"schemaVersion":99,"id":"x","name":"x","category":"sketch","tool":"brush","tip":{"kind":"parametric","hardness":0.5,"roundness":1.0,"angleRad":0.0,"followStrokeAngle":false},"stroke":{"sizePx":5.0,"minSizePx":1.0,"maxSizePx":50.0,"opacity":1.0,"flow":1.0,"spacing":0.1,"accumulatePerStroke":true,"stabilizer":0.0},"scatter":{"positionJitter":0.0,"sizeJitter":0.0,"angleJitterRad":0.0},"grain":{"builtinId":"tooth_paper_fine","enabled":false,"intensity":0.0,"scale":1.0},"dynamics":{"pressureToSize":[0,1,1,1],"pressureToFlow":[0,1,1,1],"tiltToRoundness":0.0,"velocityFallbackToSize":[0,1,1,1],"velocityFallbackToOpacity":[0,1,1,1]}}"#;
        assert!(BrushPreset::from_json(bad_schema).is_err());
    }

    #[test]
    fn symmetry_linear_double_reflection_identity() {
        let angles = [0.0f32, FRAC_PI_4, std::f32::consts::FRAC_PI_2, 1.13];
        let pt = (142.75, -83.5);
        for angle in angles {
            let sym = SymmetryConfig {
                enabled: true,
                mode: SymmetryMode::Linear,
                origin_x: 35.2,
                origin_y: -19.8,
                angle_rad: angle,
                radial_segments: 6,
                kaleidoscope: false,
            };
            let insts = sym.transform_point(pt.0, pt.1, 0.35, 0.6, -0.2);
            assert_eq!(insts.len(), 2);
            let m = insts[1];
            let back = sym.transform_point(m.x, m.y, m.angle_rad, m.tilt_x, m.tilt_y)[1];
            assert_approx(back.x, pt.0, 1e-4);
            assert_approx(back.y, pt.1, 1e-4);
            assert_approx(back.tilt_x, 0.6, 1e-5);
            assert_approx(back.tilt_y, -0.2, 1e-5);
            assert_approx(back.angle_rad, 0.35, 1e-5);
        }
    }

    #[test]
    fn symmetry_radial_and_kaleidoscope_counts_and_positions() {
        let sym_radial = SymmetryConfig {
            enabled: true,
            mode: SymmetryMode::Radial,
            origin_x: 10.0,
            origin_y: -20.0,
            angle_rad: std::f32::consts::FRAC_PI_2,
            radial_segments: 6,
            kaleidoscope: false,
        };
        let r_insts = sym_radial.transform_point(110.0, -20.0, 0.0, 0.0, 0.0);
        assert_eq!(r_insts.len(), 6);
        for inst in &r_insts {
            let d = ((inst.x - 10.0).powi(2) + (inst.y + 20.0).powi(2)).sqrt();
            assert_approx(d, 100.0, 1e-3);
        }

        let sym_kaleid = SymmetryConfig {
            kaleidoscope: true,
            ..sym_radial
        };
        let k_insts = sym_kaleid.transform_point(110.0, 15.0, 0.2, 0.3, -0.1);
        assert_eq!(k_insts.len(), 12);
    }

    #[test]
    fn brush_stroke_with_symmetry_mirrors_pixels_and_undoes_atomically() {
        let mut doc = Document::new("SymStroke");
        doc.symmetry.enabled = true;
        doc.symmetry.mode = SymmetryMode::Linear;
        doc.symmetry.origin_x = 0.0;
        doc.symmetry.origin_y = 0.0;
        doc.symmetry.angle_rad = std::f32::consts::FRAC_PI_2;

        let mut engine = StrokeEngine::new();
        let mut history = HistoryStack::default();
        let mass = builtin_presets()
            .into_iter()
            .find(|p| p.id == "builtin.mass.silhouette")
            .unwrap();

        let p0 = StrokeInput {
            x: 80.0,
            y: 40.0,
            pressure: 1.0,
            tilt_x: 0.0,
            tilt_y: 0.0,
            timestamp_ms: 0.0,
            pointer_kind: PointerKind::Pen,
        };
        assert!(engine.begin_stroke(&mut doc, mass, BrushColor::rgba(0, 0, 0, 255), p0, 1));
        assert!(engine.end_stroke(&mut doc, &mut history));

        assert!(doc.layers[0].tiles.get_pixel_world(80, 40)[3] > 200);
        assert!(doc.layers[0].tiles.get_pixel_world(-80, 40)[3] > 200);
        assert_eq!(history.undo_count(), 1);

        assert!(history.undo(&mut doc));
        assert_eq!(doc.total_tile_count(), 0);
    }

    #[test]
    fn lasso_fill_convex_concave_subtract_and_symmetry() {
        let mut doc = Document::new("Lasso");
        let mut history = HistoryStack::default();

        // Concave L-shape polygon
        let l_shape = vec![
            (10.0, 10.0),
            (60.0, 10.0),
            (60.0, 30.0),
            (30.0, 30.0),
            (30.0, 60.0),
            (10.0, 60.0),
        ];
        assert!(apply_lasso_fill(
            &mut doc,
            &mut history,
            &l_shape,
            LassoFillMode::Add,
            BrushColor::rgba(10, 20, 30, 255),
        ));
        assert_eq!(doc.layers[0].tiles.get_pixel_world(20, 20)[3], 255);
        assert_eq!(doc.layers[0].tiles.get_pixel_world(20, 50)[3], 255);
        // Inner notch must stay empty!
        assert_eq!(doc.layers[0].tiles.get_pixel_world(45, 45)[3], 0);

        // Subtract a notch inside the top bar
        let hole = vec![(15.0, 15.0), (25.0, 15.0), (25.0, 25.0), (15.0, 25.0)];
        assert!(apply_lasso_fill(
            &mut doc,
            &mut history,
            &hole,
            LassoFillMode::Subtract,
            BrushColor::rgba(0, 0, 0, 255),
        ));
        assert_eq!(doc.layers[0].tiles.get_pixel_world(20, 20)[3], 0);
        assert_eq!(doc.layers[0].tiles.get_pixel_world(50, 20)[3], 255);

        // Linear symmetry mirrors Lasso Fill
        doc.symmetry.enabled = true;
        doc.symmetry.mode = SymmetryMode::Linear;
        doc.symmetry.origin_x = 0.0;
        doc.symmetry.origin_y = 0.0;
        doc.symmetry.angle_rad = std::f32::consts::FRAC_PI_2;
        let sq = vec![(100.0, 100.0), (130.0, 100.0), (130.0, 130.0), (100.0, 130.0)];
        assert!(apply_lasso_fill(
            &mut doc,
            &mut history,
            &sq,
            LassoFillMode::Add,
            BrushColor::rgba(0, 0, 0, 255),
        ));
        assert_eq!(doc.layers[0].tiles.get_pixel_world(115, 115)[3], 255);
        assert_eq!(doc.layers[0].tiles.get_pixel_world(-115, 115)[3], 255);
    }

    #[test]
    fn floating_selection_transform_bilinear_commit_undo_and_cancel() {
        let mut doc = Document::new("Transform");
        let mut history = HistoryStack::default();

        // Fill a 40×40 block at [50..90, 50..90]
        let rect = vec![(50.0, 50.0), (90.0, 50.0), (90.0, 90.0), (50.0, 90.0)];
        assert!(apply_lasso_fill(
            &mut doc,
            &mut history,
            &rect,
            LassoFillMode::Add,
            BrushColor::rgba(20, 40, 60, 255),
        ));
        let original = doc.layers[0].tiles.get(&TileCoord::new(0, 0)).unwrap().clone();
        let initial_undo = history.undo_count();

        // Extract and cancel -> exact original bytes restored, no extra undo entry
        let sel_poly = vec![(40.0, 40.0), (100.0, 40.0), (100.0, 100.0), (40.0, 100.0)];
        let mut sel = FloatingSelection::extract_from_lasso(&mut doc, &sel_poly).expect("extract");
        assert_eq!(doc.layers[0].tiles.get_pixel_world(70, 70)[3], 0);
        sel.set_transform(TransformParams {
            tx: 120.0,
            ty: 0.0,
            ..Default::default()
        });
        sel.cancel(&mut doc);
        assert_eq!(history.undo_count(), initial_undo);
        assert_eq!(
            doc.layers[0].tiles.get(&TileCoord::new(0, 0)).unwrap().as_slice(),
            original.as_slice()
        );

        // Extract, translate +120 px right, commit -> destination painted, origin cleared, atomic undo
        let mut sel2 = FloatingSelection::extract_from_lasso(&mut doc, &sel_poly).expect("extract2");
        sel2.set_transform(TransformParams {
            tx: 120.0,
            ty: 20.0,
            scale_x: 1.0,
            scale_y: 1.0,
            rotation_rad: 0.0,
            flip_x: false,
            flip_y: false,
        });
        assert!(sel2.commit(&mut doc, &mut history));
        assert_eq!(doc.layers[0].tiles.get_pixel_world(70, 70)[3], 0);
        assert_eq!(doc.layers[0].tiles.get_pixel_world(190, 90)[3], 255);
        assert_eq!(history.undo_count(), initial_undo + 1);

        assert!(history.undo(&mut doc));
        assert_eq!(
            doc.layers[0].tiles.get(&TileCoord::new(0, 0)).unwrap().as_slice(),
            original.as_slice()
        );
    }

    #[test]
    fn guides_crud_and_head_ruler_clamping() {
        let mut guides = GuidesConfig::default();
        let gid = guides.add_horizontal(-120.0, "Hombros");
        assert_eq!(guides.horizontal_lines.len(), 1);
        assert!(guides.move_horizontal(&gid, -100.0));
        assert_eq!(guides.horizontal_lines[0].y, -100.0);
        assert!(guides.remove_horizontal(&gid));
        assert!(guides.horizontal_lines.is_empty());

        let rid = guides.add_head_ruler(-300.0, 0.0, 5.0, 99, "Canon");
        assert_eq!(guides.head_rulers[0].heads, 12);
        assert!(guides.head_rulers[0].bottom_y - guides.head_rulers[0].top_y >= 20.0);
        assert!(guides.update_head_ruler(&rid, -250.0, -200.0, 300.0, 7));
        assert_eq!(guides.head_rulers[0].heads, 7);
        assert!(guides.remove_head_ruler(&rid));
        assert!(guides.head_rulers.is_empty());
    }

    #[test]
    fn compositor_blend_modes_match_w3c_reference_values() {
        let base = [0.5, 0.25, 0.75, 1.0];
        let src = [0.4, 0.8, 0.2, 1.0];

        let normal = composite_pixel(base, src, BlendMode::Normal);
        assert_approx(normal[0], 0.4, 1e-5);

        let mult = composite_pixel(base, src, BlendMode::Multiply);
        assert_approx(mult[0], 0.2, 1e-5);
        assert_approx(mult[1], 0.2, 1e-5);
        assert_approx(mult[2], 0.15, 1e-5);

        let screen = composite_pixel(base, src, BlendMode::Screen);
        assert_approx(screen[0], 0.7, 1e-5);
        assert_approx(screen[1], 0.85, 1e-5);

        let overlay = composite_pixel(base, src, BlendMode::Overlay);
        // b=0.5 >= 0.5 -> 1 - 2*(0.5)*(0.6) = 0.4
        assert_approx(overlay[0], 0.4, 1e-5);
        // b=0.25 < 0.5 -> 2*0.25*0.8 = 0.4
        assert_approx(overlay[1], 0.4, 1e-5);
    }

    #[test]
    fn compositor_clipping_mask_and_hidden_base_behavior() {
        let mut doc = Document::new("Clip");
        let mut history = HistoryStack::default();

        // Base silhouette on layer 0: [10..30, 10..30]
        doc.layers[0].tiles.set_pixel_world(15, 15, [200, 200, 200, 255]);
        // Layer 1 clipped to layer 0: pixel inside (15,15) and outside (40,40)
        add_layer_with_history(&mut doc, &mut history, "Clipped");
        doc.set_layer_clipping_mask(1, true);
        doc.layers[1].tiles.set_pixel_world(15, 15, [255, 0, 0, 255]);
        doc.layers[1].tiles.set_pixel_world(40, 40, [255, 0, 0, 255]);

        let out = composite_region(&doc, 10, 10, 40, 40, false, true);
        let px_in = &out[((5 * 40) + 5) * 4..((5 * 40) + 5) * 4 + 4];
        let px_out = &out[((30 * 40) + 30) * 4..((30 * 40) + 30) * 4 + 4];
        assert_eq!(px_in, &[255, 0, 0, 255]);
        assert_eq!(px_out, &[0, 0, 0, 0]);

        // Hide base layer -> clipped layer disappears too
        doc.set_layer_visible(0, false);
        let hidden = composite_region(&doc, 10, 10, 40, 40, false, true);
        let px_in_hidden = &hidden[((5 * 40) + 5) * 4..((5 * 40) + 5) * 4 + 4];
        assert_eq!(px_in_hidden, &[0, 0, 0, 0]);
    }

    #[test]
    fn compositor_blue_pencil_tint_remaps_dark_strokes_non_destructively() {
        let mut doc = Document::new("BluePencil");
        doc.layers[0].tiles.set_pixel_world(2, 2, [0, 0, 0, 255]);
        doc.set_layer_blue_pencil(0, true, "#2f7de1", 1.0);

        let tinted = composite_region(&doc, 0, 0, 4, 4, false, true);
        let idx = (2 * 4 + 2) * 4;
        assert_eq!(tinted[idx], 0x2f);
        assert_eq!(tinted[idx + 1], 0x7d);
        assert_eq!(tinted[idx + 2], 0xe1);
        assert_eq!(tinted[idx + 3], 255);

        let raw = composite_region(&doc, 0, 0, 4, 4, false, false);
        assert_eq!(&raw[idx..idx + 4], &[0, 0, 0, 255]);
    }

    #[test]
    fn layer_crud_reorder_duplicate_and_merge_down_with_undo_redo() {
        let mut doc = Document::new("Layers");
        let mut history = HistoryStack::default();

        doc.layers[0].tiles.set_pixel_world(10, 10, [120, 120, 120, 255]);
        let uid0 = doc.layers[0].uid;

        let idx1 = add_layer_with_history(&mut doc, &mut history, "Color");
        assert_eq!(idx1, 1);
        let uid1 = doc.layers[1].uid;
        doc.layers[1].tiles.set_pixel_world(10, 10, [200, 40, 20, 255]);

        // Reorder preserves stable runtime UIDs
        assert!(reorder_layer_with_history(&mut doc, &mut history, 1, 0));
        assert_eq!(doc.layers[0].uid, uid1);
        assert_eq!(doc.layers[1].uid, uid0);

        // Undo reorder
        assert!(history.undo(&mut doc));
        assert_eq!(doc.layers[0].uid, uid0);
        assert_eq!(doc.layers[1].uid, uid1);

        // Merge down replaces lower pixel with upper opaque red
        assert!(merge_down_with_history(&mut doc, &mut history, 1));
        assert_eq!(doc.layers.len(), 1);
        assert_eq!(doc.layers[0].tiles.get_pixel_world(10, 10), [200, 40, 20, 255]);

        // Undo merge restores both layers and original base pixel
        assert!(history.undo(&mut doc));
        assert_eq!(doc.layers.len(), 2);
        assert_eq!(doc.layers[0].tiles.get_pixel_world(10, 10), [120, 120, 120, 255]);
        assert_eq!(doc.layers[1].tiles.get_pixel_world(10, 10), [200, 40, 20, 255]);

        // Duplicate & delete with undo
        let dup_idx = duplicate_layer_with_history(&mut doc, &mut history, 1).unwrap();
        assert_eq!(doc.layers.len(), 3);
        assert!(delete_layer_with_history(&mut doc, &mut history, dup_idx));
        assert_eq!(doc.layers.len(), 2);
        assert!(history.undo(&mut doc));
        assert_eq!(doc.layers.len(), 3);
    }

    #[test]
    fn references_crud_and_transform_clamping() {
        let mut refs = ReferencesConfig::default();
        let id = refs.add("Armadura", "image/png", 1280, 720, -200.0, 50.0);
        assert_eq!(refs.items.len(), 1);
        assert!(refs.items[0].scale < 1.0); // oversized auto-fit
        assert!(refs.update_transform(&id, 10.0, 20.0, 99.0, 0.5, true));
        assert_eq!(refs.items[0].scale, 16.0);
        assert!(refs.set_locked(&id, true));
        assert!(!refs.update_transform(&id, 0.0, 0.0, 1.0, 0.0, false));
        assert!(refs.remove(&id));
        assert!(refs.items.is_empty());
    }

    #[test]
    fn sketyr_archive_round_trip_preserves_pixels_and_metadata() {
        let mut doc = Document::new("Guerrera Norte");
        let mut history = HistoryStack::default();

        // Layer 0: tile in negative quadrant (-1, -1)
        doc.layers[0].tiles.set_pixel_world(-10, -20, [20, 30, 40, 255]);
        doc.set_layer_alpha_lock(0, true);

        // Layer 1: clipped Multiply + Blue Pencil + tile in (2, -1)
        add_layer_with_history(&mut doc, &mut history, "Encaje");
        doc.set_layer_clipping_mask(1, true);
        doc.set_layer_blend_mode(1, BlendMode::Multiply);
        doc.set_layer_opacity(1, 0.75);
        doc.set_layer_blue_pencil(1, true, "#2f7de1", 0.9);
        doc.layers[1].tiles.set_pixel_world(1100, -5, [255, 0, 0, 255]);

        // Symmetry, guides, references (+ embedded bytes), export frame
        doc.symmetry.enabled = true;
        doc.symmetry.mode = SymmetryMode::Radial;
        doc.symmetry.radial_segments = 8;
        doc.guides.add_horizontal(-120.0, "Hombros");
        doc.guides.add_head_ruler(-300.0, -300.0, 400.0, 7, "Canon 7");

        let ref_id = doc.references.add("Hombrera", "image/png", 64, 64, -500.0, 100.0);
        let dummy_ref_blob = vec![0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4];
        doc.reference_blobs.insert(ref_id.clone(), dummy_ref_blob.clone());
        doc.add_export_frame("turnaround", "turnaround_3_1", -900.0, -380.0, 2400, 800);

        let archive = write_sketyr_bytes(&doc).expect("write .sketyr");
        let loaded = read_sketyr_bytes(&archive).expect("read .sketyr");

        assert_eq!(loaded.name, "Guerrera Norte");
        assert_eq!(loaded.layers.len(), 2);
        assert_eq!(loaded.layers[0].tiles.get_pixel_world(-10, -20), [20, 30, 40, 255]);
        assert_eq!(loaded.layers[0].kind, LayerKind::Raster { alpha_lock: true });
        assert_eq!(loaded.layers[1].blend_mode, BlendMode::Multiply);
        assert!(loaded.layers[1].clipping_mask);
        assert!(loaded.layers[1].blue_pencil_tint.enabled);
        assert_eq!(loaded.layers[1].tiles.get_pixel_world(1100, -5), [255, 0, 0, 255]);
        assert_eq!(loaded.symmetry.mode, SymmetryMode::Radial);
        assert_eq!(loaded.symmetry.radial_segments, 8);
        assert_eq!(loaded.guides.horizontal_lines.len(), 1);
        assert_eq!(loaded.guides.head_rulers.len(), 1);
        assert_eq!(loaded.reference_blobs.get(&ref_id), Some(&dummy_ref_blob));
        assert_eq!(loaded.export_frames.len(), 1);
        assert_eq!(loaded.export_frames[0].width, 2400);
    }

    #[test]
    fn sketyr_archive_rejects_path_traversal_and_bad_schema() {
        use std::io::{Cursor, Write};
        use zip::write::SimpleFileOptions;
        use zip::ZipWriter;

        let mut evil = Cursor::new(Vec::new());
        {
            let mut z = ZipWriter::new(&mut evil);
            z.start_file("../escape.txt", SimpleFileOptions::default()).unwrap();
            z.write_all(b"nope").unwrap();
            z.finish().unwrap();
        }
        assert!(read_sketyr_bytes(&evil.into_inner()).is_err());

        let mut bad_schema = Cursor::new(Vec::new());
        {
            let mut z = ZipWriter::new(&mut bad_schema);
            z.start_file("project.json", SimpleFileOptions::default()).unwrap();
            z.write_all(br##"{"schemaVersion":99,"app":{"id":"x","version":"0"},"project":{"name":"x"},"camera":{"panX":0,"panY":0,"zoom":1,"rotationRad":0,"flipX":false},"paper":{"color":"#e8e4da","colorRgba":[1,1,1,1],"grainEnabled":false,"grainIntensity":0,"gridEnabled":false,"gridSpacing":64},"symmetry":{"enabled":false,"mode":"linear","originX":0,"originY":0,"angleRad":0,"radialSegments":6,"kaleidoscope":false},"guides":{"visible":true,"horizontalLines":[],"headRulers":[]},"layers":[],"activeLayerIndex":0,"references":{"visible":true,"aboveLayers":true,"items":[]},"exportFrames":[]}"##).unwrap();
            z.finish().unwrap();
        }
        assert!(read_sketyr_bytes(&bad_schema.into_inner()).is_err());
    }

    #[test]
    fn export_region_and_per_layer_png_produces_valid_straight_alpha_pngs() {
        let mut doc = Document::new("Export");
        let mut history = HistoryStack::default();
        doc.layers[0].tiles.set_pixel_world(5, 5, [10, 20, 30, 255]);
        add_layer_with_history(&mut doc, &mut history, "Cutout");
        doc.layers[1].tiles.set_pixel_world(5, 5, [200, 0, 0, 255]);
        doc.layers[1].tiles.set_pixel_world(12, 12, [0, 200, 0, 255]);

        let bounds = document_content_bounds(&doc, 0).expect("bounds");
        assert_eq!(bounds.x, 5);
        assert_eq!(bounds.y, 5);
        assert_eq!(bounds.width, 8);
        assert_eq!(bounds.height, 8);

        let transparent_png = export_region_png(&doc, 0, 0, 20, 20, false, true).unwrap();
        let (w, h, rgba) = decode_png_rgba(&transparent_png, 1024).unwrap();
        assert_eq!((w, h), (20, 20));
        assert_eq!(&rgba[0..4], &[0, 0, 0, 0]);
        let idx55 = (5 * 20 + 5) * 4;
        assert_eq!(&rgba[idx55..idx55 + 4], &[200, 0, 0, 255]);

        let paper_png = export_region_png(&doc, 0, 0, 20, 20, true, true).unwrap();
        let (_, _, prgba) = decode_png_rgba(&paper_png, 1024).unwrap();
        assert_eq!(prgba[3], 255); // paper opaque

        let layer_png = export_layer_png(&doc, 1, 0, 0, 20, 20, true).unwrap();
        let (_, _, lrgba) = decode_png_rgba(&layer_png, 1024).unwrap();
        let idx12 = (12 * 20 + 12) * 4;
        assert_eq!(&lrgba[idx12..idx12 + 4], &[0, 200, 0, 255]);
    }
}
