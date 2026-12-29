import { Injectable, computed, signal } from '@angular/core';
import initWasm, { SketyrSession, type InitOutput } from '../../wasm-pkg/sketyr_wasm';
import {
  EXPORT_FRAME_PRESETS,
  type ActiveTool,
  type BlendMode,
  type BrushPreset,
  type CameraState,
  type ContentBounds,
  type EngineStats,
  type ExportFrameState,
  type FloatingSelectionState,
  type GuidesState,
  type HistoryState,
  type LayerState,
  type PaperPreset,
  type PaperState,
  type PointerKindCode,
  type ReferencesState,
  type SymmetryMode,
  type SymmetryState,
  type TileRangeState,
  type TransformParams,
} from './models';

const DEFAULT_CAMERA: CameraState = {
  panX: 0,
  panY: 0,
  zoom: 1,
  rotationRad: 0,
  flipX: false,
};

const DEFAULT_PAPER: PaperState = {
  color: '#e8e4da',
  colorRgba: [0xe8 / 255, 0xe4 / 255, 0xda / 255, 1],
  grainEnabled: true,
  grainIntensity: 0.14,
  gridEnabled: true,
  gridSpacing: 64,
};

const DEFAULT_SYMMETRY: SymmetryState = {
  enabled: false,
  mode: 'linear',
  originX: 0,
  originY: 0,
  angleRad: Math.PI / 2,
  radialSegments: 6,
  kaleidoscope: false,
};

const DEFAULT_GUIDES: GuidesState = {
  visible: true,
  horizontalLines: [],
  headRulers: [],
};

const DEFAULT_REFERENCES: ReferencesState = {
  visible: true,
  aboveLayers: true,
  items: [],
};

const DEFAULT_RANGE: TileRangeState = {
  minTx: -1,
  maxTx: 1,
  minTy: -1,
  maxTy: 1,
};

const DEFAULT_HISTORY: HistoryState = {
  canUndo: false,
  canRedo: false,
  undoCount: 0,
  redoCount: 0,
  memoryBytes: 0,
};

function parseHexRgba(hex: string): [number, number, number, number] | null {
  const clean = hex.trim().replace(/^#/, '');
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return null;
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
    255,
  ];
}

@Injectable({ providedIn: 'root' })
export class WasmEngineService {
  private wasmOutput: InitOutput | null = null;
  private session: SketyrSession | null = null;
  private viewportW = 1280;
  private viewportH = 720;
  private lastBrushPresetId = 'builtin.pencil.graphite';
  private lastEraserPresetId = 'builtin.eraser.hard';
  private preBarrelPresetId: string | null = null;
  private savedUndoDepth: number | null = 0;

  readonly ready = signal(false);
  readonly error = signal<string | null>(null);
  readonly documentName = signal('Sin título.sketyr');
  readonly dirty = signal(false);
  readonly camera = signal<CameraState>(DEFAULT_CAMERA);
  readonly paper = signal<PaperState>(DEFAULT_PAPER);
  readonly tileRange = signal<TileRangeState>(DEFAULT_RANGE);
  readonly stats = signal<EngineStats>({
    schemaVersion: 1,
    tileSize: 512,
    layerCount: 1,
    totalTileCount: 0,
  });
  readonly activeTool = signal<ActiveTool>('brush');
  readonly presets = signal<BrushPreset[]>([]);
  readonly activePreset = signal<BrushPreset | null>(null);
  readonly brushColor = signal<string>('#000000');
  readonly symmetry = signal<SymmetryState>(DEFAULT_SYMMETRY);
  readonly guides = signal<GuidesState>(DEFAULT_GUIDES);
  readonly silhouetteTest = signal(false);
  readonly placingSymmetryAxis = signal(false);
  readonly floatingSelection = signal<FloatingSelectionState | null>(null);
  readonly floatingRevision = signal(0);
  readonly layers = signal<LayerState[]>([]);
  readonly activeLayerIndex = signal(0);
  readonly activeLayer = computed(() => this.layers()[this.activeLayerIndex()] ?? null);
  readonly references = signal<ReferencesState>(DEFAULT_REFERENCES);
  readonly selectedReferenceId = signal<string | null>(null);
  readonly exportFrames = signal<ExportFrameState[]>([]);
  readonly selectedExportFrameId = signal<string | null>(null);
  readonly history = signal<HistoryState>(DEFAULT_HISTORY);
  readonly renderVersion = signal(0);

  readonly referenceBitmaps = new Map<string, ImageBitmap>();
  readonly referenceRawBytes = new Map<string, Uint8Array>();

  readonly visibleTileCount = computed(() => {
    const r = this.tileRange();
    const w = Math.max(0, r.maxTx - r.minTx + 1);
    const h = Math.max(0, r.maxTy - r.minTy + 1);
    return w * h;
  });

  readonly zoomPercent = computed(() => Math.round(this.camera().zoom * 100));
  readonly rotationDeg = computed(() => Math.round((this.camera().rotationRad * 180) / Math.PI));

  async init(): Promise<void> {
    if (this.ready()) return;
    try {
      this.wasmOutput = await initWasm({
        module_or_path: '/wasm/sketyr_wasm_bg.wasm',
      });
      this.session = new SketyrSession();
      this.syncStats();
      this.syncCamera();
      this.syncPaper();
      this.syncPresets();
      this.syncSymmetry();
      this.syncGuides();
      this.syncLayers();
      this.syncReferences();
      this.syncExportFrames();
      this.syncHistory();
      this.brushColor.set(this.session.get_brush_color_hex());
      this.ready.set(true);
      this.bumpRender();
    } catch (err) {
      this.error.set(err instanceof Error ? err.message : String(err));
    }
  }

  setViewportSize(width: number, height: number): void {
    this.viewportW = Math.max(1, width);
    this.viewportH = Math.max(1, height);
    this.updateVisibleTiles();
  }

  // --- Camera ---

  pan(deltaSx: number, deltaSy: number): void {
    if (!this.session) return;
    this.session.pan_by_screen_delta(deltaSx, deltaSy);
    this.syncCamera();
    this.bumpRender();
  }

  zoomAt(factor: number, sx: number, sy: number): void {
    if (!this.session) return;
    this.session.zoom_at_screen_point(factor, sx, sy, this.viewportW, this.viewportH);
    this.syncCamera();
    this.bumpRender();
  }

  rotateBy(deltaRad: number): void {
    if (!this.session) return;
    this.session.rotate_by(deltaRad);
    this.syncCamera();
    this.bumpRender();
  }

  setRotationSnapped(targetRad: number, snapStepRad: number): void {
    if (!this.session) return;
    this.session.set_rotation_snapped(targetRad, snapStepRad);
    this.syncCamera();
    this.bumpRender();
  }

  resetRotation(): void {
    if (!this.session) return;
    this.session.reset_rotation();
    this.syncCamera();
    this.bumpRender();
  }

  toggleFlipX(): void {
    if (!this.session) return;
    this.session.toggle_flip_x();
    this.syncCamera();
    this.bumpRender();
  }

  resetView(): void {
    if (!this.session) return;
    this.session.reset_view();
    this.syncCamera();
    this.bumpRender();
  }

  screenToWorld(sx: number, sy: number): { x: number; y: number } {
    if (!this.session) {
      return { x: sx - this.viewportW * 0.5, y: sy - this.viewportH * 0.5 };
    }
    return {
      x: this.session.screen_to_world_x(sx, sy, this.viewportW, this.viewportH),
      y: this.session.screen_to_world_y(sx, sy, this.viewportW, this.viewportH),
    };
  }

  updateVisibleTiles(): void {
    if (!this.session) return;
    const raw = this.session.visible_tile_range_json(this.viewportW, this.viewportH);
    const parsed = JSON.parse(raw) as TileRangeState;
    this.tileRange.set(parsed);
  }

  // --- Paper ---

  setPaperPreset(preset: PaperPreset): void {
    if (!this.session) return;
    this.session.set_paper_preset(preset.hex, preset.rgb[0], preset.rgb[1], preset.rgb[2]);
    this.syncPaper();
    this.bumpRender();
  }

  setGrainEnabled(enabled: boolean): void {
    if (!this.session) return;
    this.session.set_grain_enabled(enabled);
    this.syncPaper();
    this.bumpRender();
  }

  setGrainIntensity(intensity: number): void {
    if (!this.session) return;
    this.session.set_grain_intensity(intensity);
    this.syncPaper();
    this.bumpRender();
  }

  setGridEnabled(enabled: boolean): void {
    if (!this.session) return;
    this.session.set_grid_enabled(enabled);
    this.syncPaper();
    this.bumpRender();
  }

  toggleGrid(): void {
    this.setGridEnabled(!this.paper().gridEnabled);
  }

  setGridSpacing(spacing: number): void {
    if (!this.session) return;
    this.session.set_grid_spacing(spacing);
    this.syncPaper();
    this.bumpRender();
  }

  // --- Tools & Brush Presets ---

  setActiveTool(tool: ActiveTool): void {
    if (this.floatingSelection() && tool !== 'transform') {
      this.commitTransform();
    }
    this.placingSymmetryAxis.set(false);
    if (tool === 'pan' || tool === 'lasso_fill' || tool === 'transform') {
      this.activeTool.set(tool);
      return;
    }
    if (!this.session) {
      this.activeTool.set(tool);
      return;
    }
    const targetId = tool === 'eraser' ? this.lastEraserPresetId : this.lastBrushPresetId;
    if (this.session.select_preset(targetId)) {
      this.syncPresets();
    }
    this.activeTool.set(tool);
  }

  selectPreset(id: string): void {
    if (!this.session) return;
    if (!this.session.select_preset(id)) return;
    this.syncPresets();
    const active = this.activePreset();
    if (active) {
      if (active.tool === 'eraser') {
        this.lastEraserPresetId = active.id;
        this.activeTool.set('eraser');
      } else {
        this.lastBrushPresetId = active.id;
        this.activeTool.set('brush');
      }
    }
  }

  updateActivePreset(preset: BrushPreset): void {
    if (!this.session) return;
    this.session.update_active_preset_json(JSON.stringify(preset));
    this.syncPresets();
  }

  duplicateActivePreset(): BrushPreset | null {
    const active = this.activePreset();
    if (!this.session || !active) return null;
    const copy: BrushPreset = {
      ...structuredClone(active),
      id: `custom.${Date.now().toString(36)}.${Math.random().toString(36).slice(2, 6)}`,
      name: `${active.name} (copia)`,
    };
    this.session.upsert_preset_json(JSON.stringify(copy));
    this.syncPresets();
    return this.activePreset();
  }

  createNewPreset(): BrushPreset | null {
    const base = this.activePreset() ?? this.presets()[0];
    if (!this.session || !base) return null;
    const isEraser = this.activeTool() === 'eraser';
    const next: BrushPreset = {
      ...structuredClone(base),
      id: `custom.${Date.now().toString(36)}.${Math.random().toString(36).slice(2, 6)}`,
      name: isEraser ? 'Goma personalizada' : 'Pincel personalizado',
      category: isEraser ? 'eraser' : 'sketch',
      tool: isEraser ? 'eraser' : 'brush',
    };
    this.session.upsert_preset_json(JSON.stringify(next));
    this.syncPresets();
    return this.activePreset();
  }

  deletePreset(id: string): boolean {
    if (!this.session) return false;
    const ok = this.session.delete_preset(id);
    if (ok) {
      this.syncPresets();
      const active = this.activePreset();
      if (active) {
        if (active.tool === 'eraser') {
          this.lastEraserPresetId = active.id;
        } else {
          this.lastBrushPresetId = active.id;
        }
      }
    }
    return ok;
  }

  importPresetJson(json: string): { ok: true; id: string } | { ok: false; error: string } {
    if (!this.session) {
      return { ok: false, error: 'El motor WASM aún no está listo.' };
    }
    try {
      const id = this.session.upsert_preset_json(json);
      this.syncPresets();
      const active = this.activePreset();
      if (active) {
        if (active.tool === 'eraser') {
          this.lastEraserPresetId = active.id;
          this.activeTool.set('eraser');
        } else {
          this.lastBrushPresetId = active.id;
          this.activeTool.set('brush');
        }
      }
      return { ok: true, id };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  exportActivePresetJson(): string {
    const active = this.activePreset();
    return active ? JSON.stringify(active, null, 2) : '';
  }

  resetBuiltinPresets(): void {
    if (!this.session) return;
    this.session.reset_builtin_presets();
    this.syncPresets();
  }

  setBrushColorHex(hex: string): void {
    if (!this.session) return;
    const rgba = parseHexRgba(hex);
    if (!rgba) return;
    this.session.set_brush_color(rgba[0], rgba[1], rgba[2], rgba[3]);
    this.brushColor.set(this.session.get_brush_color_hex());
  }

  setBrushSize(sizePx: number): void {
    if (!this.session) return;
    this.session.set_brush_size(sizePx);
    this.syncPresets();
  }

  adjustBrushSize(multiplier: number): void {
    const active = this.activePreset();
    if (!active) return;
    const next = Math.max(
      active.stroke.minSizePx,
      Math.min(active.stroke.maxSizePx, Math.round(active.stroke.sizePx * multiplier * 10) / 10),
    );
    this.setBrushSize(next);
  }

  setBrushOpacity(opacity: number): void {
    if (!this.session) return;
    this.session.set_brush_opacity(opacity);
    this.syncPresets();
  }

  setBrushFlow(flow: number): void {
    if (!this.session) return;
    this.session.set_brush_flow(flow);
    this.syncPresets();
  }

  setBrushStabilizer(stabilizer: number): void {
    if (!this.session) return;
    this.session.set_brush_stabilizer(stabilizer);
    this.syncPresets();
  }

  // --- Hot-path Stroke API (zero Angular signal churn during pushStrokePoint) ---

  beginStroke(
    wx: number,
    wy: number,
    pressure: number,
    tiltX: number,
    tiltY: number,
    timestampMs: number,
    pointerKind: PointerKindCode,
    temporaryEraser = false,
  ): boolean {
    if (!this.session) return false;
    if (temporaryEraser && this.activePreset()?.tool !== 'eraser') {
      this.preBarrelPresetId = this.activePreset()?.id ?? null;
      this.session.select_preset(this.lastEraserPresetId);
    }
    const started = this.session.stroke_begin(
      wx,
      wy,
      pressure,
      tiltX,
      tiltY,
      timestampMs,
      pointerKind,
    );
    if (!started && this.preBarrelPresetId) {
      this.session.select_preset(this.preBarrelPresetId);
      this.preBarrelPresetId = null;
    }
    return started;
  }

  pushStrokePoint(
    wx: number,
    wy: number,
    pressure: number,
    tiltX: number,
    tiltY: number,
    timestampMs: number,
    pointerKind: PointerKindCode,
  ): void {
    this.session?.stroke_push(wx, wy, pressure, tiltX, tiltY, timestampMs, pointerKind);
  }

  endStroke(): boolean {
    if (!this.session) return false;
    const prevUndoCount = this.history().undoCount;
    const committed = this.session.stroke_end();
    if (committed && this.savedUndoDepth !== null && prevUndoCount < this.savedUndoDepth) {
      this.savedUndoDepth = null;
    }
    if (this.preBarrelPresetId) {
      this.session.select_preset(this.preBarrelPresetId);
      this.preBarrelPresetId = null;
    }
    this.syncStats();
    this.syncHistory();
    this.bumpRender();
    return committed;
  }

  cancelStroke(): void {
    if (!this.session) return;
    this.session.stroke_cancel();
    if (this.preBarrelPresetId) {
      this.session.select_preset(this.preBarrelPresetId);
      this.preBarrelPresetId = null;
    }
    this.syncStats();
    this.bumpRender();
  }

  // --- Symmetry ---

  toggleSymmetry(): void {
    if (!this.session) return;
    this.session.toggle_symmetry();
    this.syncSymmetry();
    this.bumpRender();
  }

  setSymmetryEnabled(enabled: boolean): void {
    if (!this.session) return;
    this.session.set_symmetry_enabled(enabled);
    this.syncSymmetry();
    this.bumpRender();
  }

  setSymmetryMode(mode: SymmetryMode): void {
    if (!this.session) return;
    this.session.set_symmetry_mode(mode);
    this.syncSymmetry();
    this.bumpRender();
  }

  setSymmetryOrigin(x: number, y: number): void {
    if (!this.session) return;
    this.session.set_symmetry_origin(x, y);
    this.syncSymmetry();
  }

  centerSymmetryInView(): void {
    if (!this.session) return;
    const cam = this.camera();
    this.session.set_symmetry_origin(cam.panX, cam.panY);
    this.session.set_symmetry_enabled(true);
    this.syncSymmetry();
    this.bumpRender();
  }

  setSymmetryAngle(rad: number): void {
    if (!this.session) return;
    this.session.set_symmetry_angle(rad);
    this.syncSymmetry();
  }

  setSymmetryAngleSnapped(rad: number, snapStepRad: number): void {
    if (!this.session) return;
    this.session.set_symmetry_angle_snapped(rad, snapStepRad);
    this.syncSymmetry();
  }

  setSymmetryFromTwoPoints(ax: number, ay: number, bx: number, by: number, snap45: boolean): void {
    if (!this.session) return;
    this.session.set_symmetry_from_two_points(ax, ay, bx, by, snap45);
    this.session.set_symmetry_enabled(true);
    this.placingSymmetryAxis.set(false);
    this.syncSymmetry();
    this.bumpRender();
  }

  setSymmetryRadialSegments(segments: number): void {
    if (!this.session) return;
    this.session.set_symmetry_radial_segments(Math.round(segments));
    this.syncSymmetry();
  }

  setSymmetryKaleidoscope(enabled: boolean): void {
    if (!this.session) return;
    this.session.set_symmetry_kaleidoscope(enabled);
    this.syncSymmetry();
  }

  startPlacingSymmetryAxis(): void {
    this.placingSymmetryAxis.set(true);
  }

  cancelPlacingSymmetryAxis(): void {
    this.placingSymmetryAxis.set(false);
  }

  // --- Silhouette Test ---

  toggleSilhouetteTest(): void {
    this.silhouetteTest.update((v) => !v);
    this.bumpRender();
  }

  // --- Lasso Fill ---

  applyLassoFill(worldCoords: number[], subtract: boolean): boolean {
    if (!this.session || worldCoords.length < 6) return false;
    const prevUndoCount = this.history().undoCount;
    const ok = this.session.apply_lasso_fill(new Float32Array(worldCoords), subtract);
    if (ok) {
      if (this.savedUndoDepth !== null && prevUndoCount < this.savedUndoDepth) {
        this.savedUndoDepth = null;
      }
      this.syncStats();
      this.syncHistory();
      this.bumpRender();
    }
    return ok;
  }

  // --- Quick Transform (FloatingSelection) ---

  beginTransformSelection(worldCoords: number[]): boolean {
    if (!this.session || worldCoords.length < 6) return false;
    const raw = this.session.begin_transform_selection(new Float32Array(worldCoords));
    const parsed = JSON.parse(raw) as FloatingSelectionState | null;
    this.floatingSelection.set(parsed);
    if (parsed) {
      this.floatingRevision.update((v) => v + 1);
      this.syncStats();
      this.bumpRender();
      return true;
    }
    return false;
  }

  updateTransformParams(params: TransformParams): void {
    if (!this.session || !this.floatingSelection()) return;
    this.session.set_transform_params(
      params.tx,
      params.ty,
      params.scaleX,
      params.scaleY,
      params.rotationRad,
      params.flipX,
      params.flipY,
    );
    const raw = this.session.get_floating_selection_json();
    this.floatingSelection.set(JSON.parse(raw) as FloatingSelectionState | null);
    this.bumpRender();
  }

  flipTransformX(): void {
    const sel = this.floatingSelection();
    if (!sel) return;
    this.updateTransformParams({ ...sel.transform, flipX: !sel.transform.flipX });
  }

  flipTransformY(): void {
    const sel = this.floatingSelection();
    if (!sel) return;
    this.updateTransformParams({ ...sel.transform, flipY: !sel.transform.flipY });
  }

  commitTransform(): boolean {
    if (!this.session || !this.floatingSelection()) return false;
    const prevUndoCount = this.history().undoCount;
    const ok = this.session.commit_transform();
    this.floatingSelection.set(null);
    if (ok && this.savedUndoDepth !== null && prevUndoCount < this.savedUndoDepth) {
      this.savedUndoDepth = null;
    }
    this.syncStats();
    this.syncHistory();
    this.bumpRender();
    return ok;
  }

  cancelTransform(): boolean {
    if (!this.session || !this.floatingSelection()) return false;
    const ok = this.session.cancel_transform();
    this.floatingSelection.set(null);
    this.syncStats();
    this.bumpRender();
    return ok;
  }

  getFloatingSelectionPixelsView(): Uint8Array | null {
    if (!this.session || !this.wasmOutput) return null;
    const ptr = this.session.floating_selection_ptr();
    const len = this.session.floating_selection_byte_len();
    if (ptr === 0 || len === 0) return null;
    return new Uint8Array(this.wasmOutput.memory.buffer, ptr, len);
  }

  // --- Proportion Guides ---

  setGuidesVisible(visible: boolean): void {
    if (!this.session) return;
    this.session.set_guides_visible(visible);
    this.syncGuides();
  }

  addHorizontalGuide(y?: number, label = 'Guía'): string {
    if (!this.session) return '';
    const targetY = y ?? this.camera().panY;
    const id = this.session.add_horizontal_guide(targetY, label);
    this.syncGuides();
    return id;
  }

  moveHorizontalGuide(id: string, y: number): void {
    if (!this.session) return;
    this.session.move_horizontal_guide(id, y);
    this.syncGuides();
  }

  removeHorizontalGuide(id: string): void {
    if (!this.session) return;
    this.session.remove_horizontal_guide(id);
    this.syncGuides();
  }

  addHeadRulerPreset(heads: number): string {
    if (!this.session) return '';
    const cam = this.camera();
    const height = Math.max(240, Math.round(this.viewportH * 0.65 / cam.zoom));
    const x = Math.round(cam.panX - Math.min(260, (this.viewportW * 0.28) / cam.zoom));
    const topY = Math.round(cam.panY - height * 0.5);
    const id = this.session.add_head_ruler(
      x,
      topY,
      topY + height,
      heads,
      `Canon ${heads} cab.`,
    );
    this.syncGuides();
    return id;
  }

  updateHeadRuler(id: string, x: number, topY: number, bottomY: number, heads: number): void {
    if (!this.session) return;
    this.session.update_head_ruler(id, x, topY, bottomY, heads);
    this.syncGuides();
  }

  removeHeadRuler(id: string): void {
    if (!this.session) return;
    this.session.remove_head_ruler(id);
    this.syncGuides();
  }

  addBodyProportionPreset(): void {
    if (!this.session) return;
    const cam = this.camera();
    const height = Math.max(280, Math.round((this.viewportH * 0.68) / cam.zoom));
    this.session.add_body_proportion_preset(cam.panY, height);
    this.syncGuides();
  }

  clearGuides(): void {
    if (!this.session) return;
    this.session.clear_guides();
    this.syncGuides();
  }

  // --- Layers ---

  selectLayer(index: number): void {
    if (!this.session) return;
    if (this.floatingSelection()) {
      this.commitTransform();
    }
    if (this.session.set_active_layer(index)) {
      this.syncLayers();
    }
  }

  addLayer(name = ''): void {
    if (!this.session) return;
    if (this.floatingSelection()) {
      this.commitTransform();
    }
    const prevUndo = this.history().undoCount;
    if (this.session.add_layer(name)) {
      this.invalidateRedoBranch(prevUndo);
      this.syncLayers();
      this.syncStats();
      this.syncHistory();
      this.bumpRender();
    }
  }

  duplicateLayer(index: number): void {
    if (!this.session) return;
    if (this.floatingSelection()) {
      this.commitTransform();
    }
    const prevUndo = this.history().undoCount;
    if (this.session.duplicate_layer(index)) {
      this.invalidateRedoBranch(prevUndo);
      this.syncLayers();
      this.syncStats();
      this.syncHistory();
      this.bumpRender();
    }
  }

  deleteLayer(index: number): void {
    if (!this.session) return;
    if (this.floatingSelection()) {
      this.commitTransform();
    }
    const prevUndo = this.history().undoCount;
    if (this.session.delete_layer(index)) {
      this.invalidateRedoBranch(prevUndo);
      this.syncLayers();
      this.syncStats();
      this.syncHistory();
      this.bumpRender();
    }
  }

  reorderLayer(from: number, to: number): void {
    if (!this.session) return;
    if (this.floatingSelection()) {
      this.commitTransform();
    }
    const prevUndo = this.history().undoCount;
    if (this.session.reorder_layer(from, to)) {
      this.invalidateRedoBranch(prevUndo);
      this.syncLayers();
      this.syncHistory();
      this.bumpRender();
    }
  }

  mergeLayerDown(index: number): void {
    if (!this.session) return;
    if (this.floatingSelection()) {
      this.commitTransform();
    }
    const prevUndo = this.history().undoCount;
    if (this.session.merge_layer_down(index)) {
      this.invalidateRedoBranch(prevUndo);
      this.syncLayers();
      this.syncStats();
      this.syncHistory();
      this.bumpRender();
    }
  }

  setLayerName(index: number, name: string): void {
    if (!this.session) return;
    if (this.session.set_layer_name(index, name)) {
      this.syncLayers();
    }
  }

  setLayerVisible(index: number, visible: boolean): void {
    if (!this.session) return;
    if (this.session.set_layer_visible(index, visible)) {
      this.syncLayers();
      this.bumpRender();
    }
  }

  setLayerLocked(index: number, locked: boolean): void {
    if (!this.session) return;
    if (this.session.set_layer_locked(index, locked)) {
      this.syncLayers();
    }
  }

  setLayerOpacity(index: number, opacity: number): void {
    if (!this.session) return;
    if (this.session.set_layer_opacity(index, opacity)) {
      this.syncLayers();
      this.bumpRender();
    }
  }

  setLayerBlendMode(index: number, mode: BlendMode): void {
    if (!this.session) return;
    if (this.session.set_layer_blend_mode(index, mode)) {
      this.syncLayers();
      this.bumpRender();
    }
  }

  toggleLayerAlphaLock(index: number): void {
    const layer = this.layers()[index];
    if (!this.session || !layer) return;
    if (this.session.set_layer_alpha_lock(index, !layer.alphaLock)) {
      this.syncLayers();
    }
  }

  toggleLayerClippingMask(index: number): void {
    const layer = this.layers()[index];
    if (!this.session || !layer) return;
    if (this.session.set_layer_clipping_mask(index, !layer.clippingMask)) {
      this.syncLayers();
      this.bumpRender();
    }
  }

  toggleLayerBluePencil(index: number): void {
    const layer = this.layers()[index];
    if (!this.session || !layer) return;
    const bp = layer.bluePencilTint;
    if (this.session.set_layer_blue_pencil(index, !bp.enabled, bp.color, bp.strength)) {
      this.syncLayers();
      this.bumpRender();
    }
  }

  setLayerBluePencil(index: number, enabled: boolean, color: string, strength: number): void {
    if (!this.session) return;
    if (this.session.set_layer_blue_pencil(index, enabled, color, strength)) {
      this.syncLayers();
      this.bumpRender();
    }
  }

  // --- Floating References (PureRef) ---

  async importReferenceFiles(
    files: FileList | File[],
    worldDropPos?: { x: number; y: number },
  ): Promise<number> {
    if (!this.session) return 0;
    const list = Array.from(files);
    const cam = this.camera();
    let added = 0;

    for (let i = 0; i < list.length; i++) {
      const file = list[i];
      if (!file.type.startsWith('image/')) continue;
      try {
        const buffer = await file.arrayBuffer();
        const bytes = new Uint8Array(buffer);
        const blob = new Blob([bytes], { type: file.type });
        const bitmap = await createImageBitmap(blob);
        const posX = (worldDropPos?.x ?? cam.panX) + i * 32;
        const posY = (worldDropPos?.y ?? cam.panY) + i * 32;
        const id = this.session.add_reference(
          file.name.replace(/\.[^.]+$/, '') || 'Referencia',
          file.type,
          bitmap.width,
          bitmap.height,
          posX,
          posY,
        );
        this.session.set_reference_bytes(id, bytes);
        this.referenceBitmaps.set(id, bitmap);
        this.referenceRawBytes.set(id, bytes);
        this.selectedReferenceId.set(id);
        added += 1;
      } catch {
        // Ignore unreadable image files
      }
    }

    if (added > 0) {
      this.syncReferences();
      this.bumpRender();
    }
    return added;
  }

  selectReference(id: string | null): void {
    this.selectedReferenceId.set(id);
  }

  setReferencesVisible(visible: boolean): void {
    if (!this.session) return;
    this.session.set_references_visible(visible);
    this.syncReferences();
    this.bumpRender();
  }

  setReferencesAboveLayers(above: boolean): void {
    if (!this.session) return;
    this.session.set_references_above_layers(above);
    this.syncReferences();
    this.bumpRender();
  }

  updateReferenceTransform(
    id: string,
    x: number,
    y: number,
    scale: number,
    rotationRad: number,
    flipX: boolean,
  ): void {
    if (!this.session) return;
    if (this.session.update_reference_transform(id, x, y, scale, rotationRad, flipX)) {
      this.syncReferences();
      this.bumpRender();
    }
  }

  setReferenceOpacity(id: string, opacity: number): void {
    if (!this.session) return;
    if (this.session.set_reference_opacity(id, opacity)) {
      this.syncReferences();
      this.bumpRender();
    }
  }

  toggleReferenceFlipX(id: string): void {
    const item = this.references().items.find((r) => r.id === id);
    if (!this.session || !item) return;
    if (this.session.set_reference_flip_x(id, !item.flipX)) {
      this.syncReferences();
      this.bumpRender();
    }
  }

  toggleReferenceLocked(id: string): void {
    const item = this.references().items.find((r) => r.id === id);
    if (!this.session || !item) return;
    if (this.session.set_reference_locked(id, !item.locked)) {
      this.syncReferences();
    }
  }

  toggleReferenceVisible(id: string): void {
    const item = this.references().items.find((r) => r.id === id);
    if (!this.session || !item) return;
    if (this.session.set_reference_visible(id, !item.visible)) {
      this.syncReferences();
      this.bumpRender();
    }
  }

  removeReference(id: string): void {
    if (!this.session) return;
    if (this.session.remove_reference(id)) {
      this.referenceBitmaps.get(id)?.close?.();
      this.referenceBitmaps.delete(id);
      this.referenceRawBytes.delete(id);
      if (this.selectedReferenceId() === id) {
        this.selectedReferenceId.set(null);
      }
      this.syncReferences();
      this.bumpRender();
    }
  }

  // --- Document Lifecycle, .sketyr Archive & Export ---

  setDocumentName(name: string): void {
    const trimmed = name.trim();
    if (!trimmed) return;
    this.session?.set_document_name(trimmed);
    this.documentName.set(trimmed.endsWith('.sketyr') ? trimmed : `${trimmed}.sketyr`);
  }

  newDocument(name = 'Sin título'): void {
    if (!this.session) return;
    this.clearReferenceBitmaps();
    this.session.new_document(name);
    this.documentName.set(name.endsWith('.sketyr') ? name : `${name}.sketyr`);
    this.floatingSelection.set(null);
    this.selectedReferenceId.set(null);
    this.selectedExportFrameId.set(null);
    this.savedUndoDepth = 0;
    this.syncAll();
    this.dirty.set(false);
    this.bumpRender();
  }

  exportSketyrBytes(): Uint8Array | null {
    if (!this.session) return null;
    if (this.floatingSelection()) {
      this.commitTransform();
    }
    return this.session.export_sketyr_bytes();
  }

  async loadSketyrBytes(bytes: Uint8Array, displayName?: string): Promise<void> {
    if (!this.session) return;
    this.clearReferenceBitmaps();
    this.session.load_sketyr_bytes(bytes);
    this.floatingSelection.set(null);
    this.selectedReferenceId.set(null);
    this.selectedExportFrameId.set(null);
    this.syncAll();

    // Decode embedded reference blobs back into ImageBitmaps for WebGL2.
    const refs = this.references();
    for (const item of refs.items) {
      const blobBytes = this.session.get_reference_bytes(item.id);
      if (blobBytes && blobBytes.length > 0) {
        try {
          const copy = new Uint8Array(blobBytes);
          const blob = new Blob([copy], { type: item.mime || 'image/png' });
          const bmp = await createImageBitmap(blob);
          this.referenceBitmaps.set(item.id, bmp);
          this.referenceRawBytes.set(item.id, copy);
        } catch {
          // Ignore unreadable embedded reference
        }
      }
    }

    const docName = displayName ?? this.session.get_document_name();
    this.documentName.set(docName.endsWith('.sketyr') ? docName : `${docName}.sketyr`);
    this.savedUndoDepth = 0;
    this.dirty.set(false);
    this.bumpRender();
  }

  addExportFramePreset(presetId: string): string {
    if (!this.session) return '';
    const preset = EXPORT_FRAME_PRESETS.find((p) => p.id === presetId) ?? EXPORT_FRAME_PRESETS[0];
    const cam = this.camera();
    const x = Math.round(cam.panX - preset.width * 0.5);
    const y = Math.round(cam.panY - preset.height * 0.5);
    const idx = this.exportFrames().length + 1;
    const id = this.session.add_export_frame(
      `marco-${idx}`,
      preset.id,
      x,
      y,
      preset.width,
      preset.height,
    );
    this.syncExportFrames();
    this.selectedExportFrameId.set(id);
    return id;
  }

  updateExportFrame(
    id: string,
    name: string,
    x: number,
    y: number,
    width: number,
    height: number,
  ): void {
    if (!this.session) return;
    if (this.session.update_export_frame(id, name, x, y, width, height)) {
      this.syncExportFrames();
    }
  }

  removeExportFrame(id: string): void {
    if (!this.session) return;
    if (this.session.remove_export_frame(id)) {
      if (this.selectedExportFrameId() === id) {
        this.selectedExportFrameId.set(null);
      }
      this.syncExportFrames();
    }
  }

  selectExportFrame(id: string | null): void {
    this.selectedExportFrameId.set(id);
  }

  getContentBounds(): ContentBounds | null {
    if (!this.session) return null;
    const raw = this.session.content_bounds_json();
    return JSON.parse(raw) as ContentBounds | null;
  }

  exportRegionPng(
    x: number,
    y: number,
    width: number,
    height: number,
    includePaper: boolean,
    applyBluePencil: boolean,
  ): Uint8Array | null {
    if (!this.session) return null;
    return this.session.export_region_png(
      Math.round(x),
      Math.round(y),
      Math.round(width),
      Math.round(height),
      includePaper,
      applyBluePencil,
    );
  }

  exportLayerPng(
    layerIdx: number,
    x: number,
    y: number,
    width: number,
    height: number,
    applyBluePencil: boolean,
  ): Uint8Array | null {
    if (!this.session) return null;
    return this.session.export_layer_png(
      layerIdx,
      Math.round(x),
      Math.round(y),
      Math.round(width),
      Math.round(height),
      applyBluePencil,
    );
  }

  // --- History & Layer ---

  undo(): boolean {
    if (!this.session) return false;
    if (this.floatingSelection()) {
      this.commitTransform();
    }
    const ok = this.session.undo();
    if (ok) {
      this.syncLayers();
      this.syncStats();
      this.syncHistory();
      this.bumpRender();
    }
    return ok;
  }

  redo(): boolean {
    if (!this.session) return false;
    if (this.floatingSelection()) {
      this.commitTransform();
    }
    const ok = this.session.redo();
    if (ok) {
      this.syncLayers();
      this.syncStats();
      this.syncHistory();
      this.bumpRender();
    }
    return ok;
  }

  clearActiveLayer(): boolean {
    if (!this.session) return false;
    const prevUndoCount = this.history().undoCount;
    const ok = this.session.clear_active_layer();
    if (ok) {
      if (this.savedUndoDepth !== null && prevUndoCount < this.savedUndoDepth) {
        this.savedUndoDepth = null;
      }
      this.syncStats();
      this.syncHistory();
      this.bumpRender();
    }
    return ok;
  }

  markSaved(): void {
    this.savedUndoDepth = this.history().undoCount;
    this.dirty.set(false);
  }

  // --- Zero-copy tile sync ---

  drainDirtyTiles(): Int32Array {
    if (!this.session) return new Int32Array(0);
    return this.session.drain_dirty_tiles();
  }

  getAllocatedVisibleTiles(layerIdx: number, range: TileRangeState): Int32Array {
    if (!this.session) return new Int32Array(0);
    return this.session.allocated_tiles_in_range(
      layerIdx,
      range.minTx,
      range.maxTx,
      range.minTy,
      range.maxTy,
    );
  }

  /** Zero-copy view into WASM linear memory for a `512×512` tile using stable layer UID. */
  getTilePixelsViewByUid(layerUid: number, tx: number, ty: number): Uint8Array | null {
    if (!this.session || !this.wasmOutput) return null;
    const ptr = this.session.tile_ptr_by_uid(layerUid, tx, ty);
    if (ptr === 0) return null;
    const len = this.session.tile_byte_len();
    return new Uint8Array(this.wasmOutput.memory.buffer, ptr, len);
  }

  /** Zero-copy view into WASM linear memory for a `512×512` tile. */
  getTilePixelsView(layerIdx: number, tx: number, ty: number): Uint8Array | null {
    if (!this.session || !this.wasmOutput) return null;
    const ptr = this.session.tile_ptr(layerIdx, tx, ty);
    if (ptr === 0) return null;
    const len = this.session.tile_byte_len();
    return new Uint8Array(this.wasmOutput.memory.buffer, ptr, len);
  }

  private syncStats(): void {
    if (!this.session) return;
    this.stats.set({
      schemaVersion: this.session.schema_version(),
      tileSize: this.session.tile_size(),
      layerCount: this.session.layer_count(),
      totalTileCount: this.session.total_tile_count(),
    });
  }

  private syncCamera(): void {
    if (!this.session) return;
    const parsed = JSON.parse(this.session.get_camera_json()) as CameraState;
    this.camera.set(parsed);
    this.updateVisibleTiles();
  }

  private syncPaper(): void {
    if (!this.session) return;
    const parsed = JSON.parse(this.session.get_paper_json()) as PaperState;
    this.paper.set(parsed);
  }

  private syncSymmetry(): void {
    if (!this.session) return;
    const parsed = JSON.parse(this.session.get_symmetry_json()) as SymmetryState;
    this.symmetry.set(parsed);
  }

  private syncGuides(): void {
    if (!this.session) return;
    const parsed = JSON.parse(this.session.get_guides_json()) as GuidesState;
    this.guides.set(parsed);
  }

  private syncLayers(): void {
    if (!this.session) return;
    const parsed = JSON.parse(this.session.get_layers_json()) as LayerState[];
    this.layers.set(parsed);
    this.activeLayerIndex.set(this.session.active_layer_index());
  }

  private syncReferences(): void {
    if (!this.session) return;
    const parsed = JSON.parse(this.session.get_references_json()) as ReferencesState;
    this.references.set(parsed);
  }

  private syncExportFrames(): void {
    if (!this.session) return;
    const parsed = JSON.parse(this.session.get_export_frames_json()) as ExportFrameState[];
    this.exportFrames.set(parsed);
  }

  private syncAll(): void {
    this.syncStats();
    this.syncCamera();
    this.syncPaper();
    this.syncPresets();
    this.syncSymmetry();
    this.syncGuides();
    this.syncLayers();
    this.syncReferences();
    this.syncExportFrames();
    this.syncHistory();
    if (this.session) {
      this.brushColor.set(this.session.get_brush_color_hex());
    }
  }

  private clearReferenceBitmaps(): void {
    for (const bmp of this.referenceBitmaps.values()) {
      bmp.close?.();
    }
    this.referenceBitmaps.clear();
    this.referenceRawBytes.clear();
  }

  private invalidateRedoBranch(prevUndoCount: number): void {
    if (this.savedUndoDepth !== null && prevUndoCount < this.savedUndoDepth) {
      this.savedUndoDepth = null;
    }
  }

  private syncPresets(): void {
    if (!this.session) return;
    const list = JSON.parse(this.session.get_presets_json()) as BrushPreset[];
    const active = JSON.parse(this.session.get_active_preset_json()) as BrushPreset | null;
    this.presets.set(list);
    this.activePreset.set(active);
    if (active) {
      if (active.tool === 'eraser') {
        this.lastEraserPresetId = active.id;
      } else {
        this.lastBrushPresetId = active.id;
      }
    }
  }

  private syncHistory(): void {
    if (!this.session) return;
    const undoCount = this.session.undo_count();
    this.history.set({
      canUndo: this.session.can_undo(),
      canRedo: this.session.can_redo(),
      undoCount,
      redoCount: this.session.redo_count(),
      memoryBytes: this.session.history_memory_bytes(),
    });
    this.dirty.set(this.savedUndoDepth === null || undoCount !== this.savedUndoDepth);
  }

  private bumpRender(): void {
    this.renderVersion.update((v) => v + 1);
  }
}
