export interface CameraState {
  panX: number;
  panY: number;
  zoom: number;
  rotationRad: number;
  flipX: boolean;
}

export interface PaperState {
  color: string;
  colorRgba: [number, number, number, number];
  grainEnabled: boolean;
  grainIntensity: number;
  gridEnabled: boolean;
  gridSpacing: number;
}

export interface TileRangeState {
  minTx: number;
  maxTx: number;
  minTy: number;
  maxTy: number;
}

export interface EngineStats {
  schemaVersion: number;
  tileSize: number;
  layerCount: number;
  totalTileCount: number;
}

export interface PaperPreset {
  id: string;
  label: string;
  hex: string;
  rgb: [number, number, number];
}

export const PAPER_PRESETS: ReadonlyArray<PaperPreset> = [
  { id: 'obsidian', label: 'Obsidiana', hex: '#1e222d', rgb: [0x1e / 255, 0x22 / 255, 0x2d / 255] },
  { id: 'graphite', label: 'Grafito', hex: '#2e3440', rgb: [0x2e / 255, 0x34 / 255, 0x40 / 255] },
  { id: 'warm', label: 'Papel cálido', hex: '#e8e4da', rgb: [0xe8 / 255, 0xe4 / 255, 0xda / 255] },
  { id: 'light', label: 'Claro', hex: '#f2f4f8', rgb: [0xf2 / 255, 0xf4 / 255, 0xf8 / 255] },
];

export type ActiveTool = 'brush' | 'eraser' | 'lasso_fill' | 'transform' | 'pan';
export type PointerKindCode = 0 | 1 | 2; // 0 = mouse, 1 = pen, 2 = touch

export type SymmetryMode = 'linear' | 'radial';

export interface SymmetryState {
  enabled: boolean;
  mode: SymmetryMode;
  originX: number;
  originY: number;
  angleRad: number;
  radialSegments: number;
  kaleidoscope: boolean;
}

export interface HorizontalGuide {
  id: string;
  y: number;
  label: string;
}

export interface HeadRuler {
  id: string;
  x: number;
  topY: number;
  bottomY: number;
  heads: number;
  label: string;
}

export interface GuidesState {
  visible: boolean;
  horizontalLines: HorizontalGuide[];
  headRulers: HeadRuler[];
}

export interface TransformParams {
  tx: number;
  ty: number;
  scaleX: number;
  scaleY: number;
  rotationRad: number;
  flipX: boolean;
  flipY: boolean;
}

export interface FloatingSelectionState {
  originX: number;
  originY: number;
  width: number;
  height: number;
  pivotX: number;
  pivotY: number;
  transform: TransformParams;
}

export type BlendMode = 'normal' | 'multiply' | 'screen' | 'overlay';

export interface BluePencilTint {
  enabled: boolean;
  color: string;
  strength: number;
}

export interface LayerState {
  uid: number;
  id: string;
  name: string;
  alphaLock: boolean;
  visible: boolean;
  locked: boolean;
  opacity: number;
  blendMode: BlendMode;
  clippingMask: boolean;
  bluePencilTint: BluePencilTint;
  tileCount: number;
}

export interface ReferenceImageState {
  id: string;
  label: string;
  mime: string;
  width: number;
  height: number;
  x: number;
  y: number;
  scale: number;
  rotationRad: number;
  flipX: boolean;
  opacity: number;
  locked: boolean;
  visible: boolean;
}

export interface ReferencesState {
  visible: boolean;
  aboveLayers: boolean;
  items: ReferenceImageState[];
}

export const BLUE_PENCIL_COLORS: ReadonlyArray<{ id: string; label: string; hex: string }> = [
  { id: 'blue', label: 'Azul encaje', hex: '#2f7de1' },
  { id: 'red', label: 'Rojo encaje', hex: '#dc2626' },
];

export interface ExportFrameState {
  id: string;
  name: string;
  preset: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ContentBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface AutosaveMeta {
  projectName: string;
  savedAtMs: number;
  sizeBytes: number;
}

export interface ExportFramePreset {
  id: string;
  label: string;
  width: number;
  height: number;
}

export const EXPORT_FRAME_PRESETS: ReadonlyArray<ExportFramePreset> = [
  { id: 'square_1_1', label: '1:1', width: 1024, height: 1024 },
  { id: 'landscape_16_9', label: '16:9', width: 1920, height: 1080 },
  { id: 'turnaround_3_1', label: 'Turnaround 3:1', width: 2400, height: 800 },
  { id: 'free', label: 'Libre', width: 1200, height: 1200 },
];

export type BrushCategory = 'sketch' | 'ink' | 'mass' | 'airbrush' | 'eraser';
export type BrushTool = 'brush' | 'eraser';
export type TipKind = 'parametric' | 'builtin';

export interface BrushTipParams {
  kind: TipKind;
  hardness: number;
  roundness: number;
  angleRad: number;
  followStrokeAngle: boolean;
}

export interface BrushStrokeParams {
  sizePx: number;
  minSizePx: number;
  maxSizePx: number;
  opacity: number;
  flow: number;
  spacing: number;
  accumulatePerStroke: boolean;
  stabilizer: number;
}

export interface BrushScatterParams {
  positionJitter: number;
  sizeJitter: number;
  angleJitterRad: number;
}

export interface BrushGrainParams {
  builtinId: string;
  enabled: boolean;
  intensity: number;
  scale: number;
}

export interface BrushDynamics {
  pressureToSize: [number, number, number, number];
  pressureToFlow: [number, number, number, number];
  tiltToRoundness: number;
  velocityFallbackToSize: [number, number, number, number];
  velocityFallbackToOpacity: [number, number, number, number];
}

export interface BrushPreset {
  schemaVersion: number;
  id: string;
  name: string;
  category: BrushCategory;
  tool: BrushTool;
  tip: BrushTipParams;
  stroke: BrushStrokeParams;
  scatter: BrushScatterParams;
  grain: BrushGrainParams;
  dynamics: BrushDynamics;
}

export interface HistoryState {
  canUndo: boolean;
  canRedo: boolean;
  undoCount: number;
  redoCount: number;
  memoryBytes: number;
}

export interface GrainOption {
  id: string;
  label: string;
}

export const GRAIN_OPTIONS: ReadonlyArray<GrainOption> = [
  { id: 'tooth_paper_fine', label: 'Papel grano fino' },
  { id: 'tooth_paper_rough', label: 'Papel grano grueso' },
  { id: 'charcoal_canvas', label: 'Lienzo / carboncillo' },
  { id: 'halftone_noise', label: 'Ruido tramado' },
];

export interface InkSwatch {
  id: string;
  label: string;
  hex: string;
}

export const INK_SWATCHES: ReadonlyArray<InkSwatch> = [
  { id: 'black', label: 'Negro', hex: '#000000' },
  { id: 'graphite', label: 'Grafito', hex: '#1e222d' },
  { id: 'chalk', label: 'Tiza', hex: '#e6edf3' },
  { id: 'blue', label: 'Azul encaje', hex: '#2f7de1' },
  { id: 'red', label: 'Rojo carmín', hex: '#e14b63' },
  { id: 'sepia', label: 'Sepia', hex: '#8c5a3c' },
  { id: 'ochre', label: 'Ocre', hex: '#f59e0b' },
];
