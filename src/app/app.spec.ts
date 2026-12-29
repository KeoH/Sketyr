import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { AppComponent } from './app';
import type {
  ActiveTool,
  BrushPreset,
  ExportFrameState,
  FloatingSelectionState,
  GuidesState,
  HistoryState,
  LayerState,
  ReferencesState,
  SymmetryState,
} from './core/models';
import { WasmEngineService } from './core/wasm-engine.service';

const SAMPLE_PRESET: BrushPreset = {
  schemaVersion: 1,
  id: 'builtin.pencil.graphite',
  name: 'Lápiz grafito',
  category: 'sketch',
  tool: 'brush',
  tip: {
    kind: 'parametric',
    hardness: 0.65,
    roundness: 0.82,
    angleRad: 0.52,
    followStrokeAngle: false,
  },
  stroke: {
    sizePx: 6,
    minSizePx: 1,
    maxSizePx: 200,
    opacity: 0.78,
    flow: 0.55,
    spacing: 0.14,
    accumulatePerStroke: true,
    stabilizer: 0.25,
  },
  scatter: { positionJitter: 0.06, sizeJitter: 0.08, angleJitterRad: 0.35 },
  grain: { builtinId: 'tooth_paper_fine', enabled: true, intensity: 0.38, scale: 1.25 },
  dynamics: {
    pressureToSize: [0, 0.35, 1, 1],
    pressureToFlow: [0, 0.18, 1, 1],
    tiltToRoundness: 0.45,
    velocityFallbackToSize: [0, 1, 1, 0.55],
    velocityFallbackToOpacity: [0, 0.95, 1, 0.45],
  },
};

function createMockEngine() {
  return {
    ready: signal(true),
    error: signal<string | null>(null),
    documentName: signal('Sin título.sketyr'),
    dirty: signal(false),
    camera: signal({ panX: 0, panY: 0, zoom: 1, rotationRad: 0, flipX: false }),
    paper: signal({
      color: '#e8e4da',
      colorRgba: [0xe8 / 255, 0xe4 / 255, 0xda / 255, 1] as [number, number, number, number],
      grainEnabled: true,
      grainIntensity: 0.14,
      gridEnabled: true,
      gridSpacing: 64,
    }),
    tileRange: signal({ minTx: -1, maxTx: 1, minTy: -1, maxTy: 1 }),
    stats: signal({ schemaVersion: 1, tileSize: 512, layerCount: 1, totalTileCount: 0 }),
    activeTool: signal<ActiveTool>('brush'),
    presets: signal<BrushPreset[]>([SAMPLE_PRESET]),
    activePreset: signal<BrushPreset | null>(SAMPLE_PRESET),
    brushColor: signal('#000000'),
    symmetry: signal<SymmetryState>({
      enabled: false,
      mode: 'linear',
      originX: 0,
      originY: 0,
      angleRad: Math.PI / 2,
      radialSegments: 6,
      kaleidoscope: false,
    }),
    guides: signal<GuidesState>({ visible: true, horizontalLines: [], headRulers: [] }),
    silhouetteTest: signal(false),
    placingSymmetryAxis: signal(false),
    floatingSelection: signal<FloatingSelectionState | null>(null),
    floatingRevision: signal(0),
    layers: signal<LayerState[]>([
      {
        uid: 1,
        id: 'lyr_1',
        name: 'Boceto 1',
        alphaLock: false,
        visible: true,
        locked: false,
        opacity: 1,
        blendMode: 'normal',
        clippingMask: false,
        bluePencilTint: { enabled: false, color: '#2f7de1', strength: 1 },
        tileCount: 0,
      },
    ]),
    activeLayerIndex: signal(0),
    activeLayer: signal<LayerState | null>({
      uid: 1,
      id: 'lyr_1',
      name: 'Boceto 1',
      alphaLock: false,
      visible: true,
      locked: false,
      opacity: 1,
      blendMode: 'normal',
      clippingMask: false,
      bluePencilTint: { enabled: false, color: '#2f7de1', strength: 1 },
      tileCount: 0,
    }),
    references: signal<ReferencesState>({ visible: true, aboveLayers: true, items: [] }),
    selectedReferenceId: signal<string | null>(null),
    referenceBitmaps: new Map<string, ImageBitmap>(),
    exportFrames: signal<ExportFrameState[]>([]),
    selectedExportFrameId: signal<string | null>(null),
    history: signal<HistoryState>({
      canUndo: false,
      canRedo: false,
      undoCount: 0,
      redoCount: 0,
      memoryBytes: 0,
    }),
    renderVersion: signal(0),
    visibleTileCount: signal(9),
    zoomPercent: signal(100),
    rotationDeg: signal(0),
    init: vi.fn(async () => {}),
    setViewportSize: vi.fn(),
    pan: vi.fn(),
    zoomAt: vi.fn(),
    rotateBy: vi.fn(),
    setRotationSnapped: vi.fn(),
    resetRotation: vi.fn(),
    toggleFlipX: vi.fn(),
    resetView: vi.fn(),
    screenToWorld: vi.fn((x: number, y: number) => ({ x, y })),
    setPaperPreset: vi.fn(),
    setGrainEnabled: vi.fn(),
    setGrainIntensity: vi.fn(),
    setGridEnabled: vi.fn(),
    toggleGrid: vi.fn(),
    setGridSpacing: vi.fn(),
    setActiveTool: vi.fn(),
    selectPreset: vi.fn(),
    updateActivePreset: vi.fn(),
    duplicateActivePreset: vi.fn(),
    createNewPreset: vi.fn(),
    deletePreset: vi.fn(),
    importPresetJson: vi.fn(() => ({ ok: true as const, id: 'custom.1' })),
    exportActivePresetJson: vi.fn(() => '{}'),
    resetBuiltinPresets: vi.fn(),
    setBrushColorHex: vi.fn(),
    setBrushSize: vi.fn(),
    adjustBrushSize: vi.fn(),
    setBrushOpacity: vi.fn(),
    setBrushFlow: vi.fn(),
    setBrushStabilizer: vi.fn(),
    beginStroke: vi.fn(() => true),
    pushStrokePoint: vi.fn(),
    endStroke: vi.fn(() => true),
    undo: vi.fn(() => true),
    redo: vi.fn(() => true),
    clearActiveLayer: vi.fn(() => true),
    drainDirtyTiles: vi.fn(() => new Int32Array(0)),
    getAllocatedVisibleTiles: vi.fn(() => new Int32Array(0)),
    getTilePixelsView: vi.fn(() => null),
    getTilePixelsViewByUid: vi.fn(() => null),
    importReferenceFiles: vi.fn(async () => 0),
    selectReference: vi.fn(),
    updateReferenceTransform: vi.fn(),
    toggleReferenceFlipX: vi.fn(),
    toggleReferenceLocked: vi.fn(),
    selectExportFrame: vi.fn(),
    updateExportFrame: vi.fn(),
    toggleSymmetry: vi.fn(),
    centerSymmetryInView: vi.fn(),
    startPlacingSymmetryAxis: vi.fn(),
    cancelPlacingSymmetryAxis: vi.fn(),
    toggleSilhouetteTest: vi.fn(),
    setGuidesVisible: vi.fn(),
    addLayer: vi.fn(),
    duplicateLayer: vi.fn(),
    mergeLayerDown: vi.fn(),
    toggleLayerAlphaLock: vi.fn(),
    toggleLayerClippingMask: vi.fn(),
    toggleLayerBluePencil: vi.fn(),
    getFloatingSelectionPixelsView: vi.fn(() => null),
    commitTransform: vi.fn(() => true),
    cancelTransform: vi.fn(() => true),
    flipTransformX: vi.fn(),
    flipTransformY: vi.fn(),
  };
}

describe('AppComponent', () => {
  it('renders studio shell with brush panel, initializes engine, and toggles Zen mode on Tab', async () => {
    const mockEngine = createMockEngine();
    await TestBed.configureTestingModule({
      imports: [AppComponent],
      providers: [{ provide: WasmEngineService, useValue: mockEngine }],
    }).compileComponents();

    const fixture = TestBed.createComponent(AppComponent);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(mockEngine.init).toHaveBeenCalledTimes(1);
    const menubar = el.querySelector('nav[role="menubar"]');
    expect(menubar).not.toBeNull();
    expect(menubar?.textContent).toContain('Archivo');
    expect(menubar?.textContent).toContain('Editar');
    expect(menubar?.textContent).toContain('Capa');
    expect(menubar?.textContent).toContain('Vista');
    expect(menubar?.textContent).toContain('Ayuda');
    expect(el.querySelector('app-titlebar .paper-swatches')).toBeNull();
    expect(el.querySelector('.project-pill .name')?.textContent?.trim()).toBe('Sin título.sketyr');
    expect(el.querySelector('app-brush-panel')).not.toBeNull();
    expect(el.querySelector('.statusbar')).not.toBeNull();

    // Right dock toggle button hides/shows inspector without entering Zen mode
    const toggleDockBtn = el.querySelector<HTMLButtonElement>(
      'app-titlebar button[aria-label="Alternar panel derecho"]',
    );
    expect(toggleDockBtn).not.toBeNull();
    toggleDockBtn?.click();
    fixture.detectChanges();
    expect(fixture.componentInstance.rightDockCollapsed()).toBe(true);
    expect(el.querySelector('.inspector')).toBeNull();
    toggleDockBtn?.click();
    fixture.detectChanges();
    expect(fixture.componentInstance.rightDockCollapsed()).toBe(false);
    expect(el.querySelector('.inspector')).not.toBeNull();

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab' }));
    fixture.detectChanges();

    expect(fixture.componentInstance.zenMode()).toBe(true);
    expect(el.querySelector('.inspector')).toBeNull();
    expect(el.querySelector('.zen-pill')).not.toBeNull();
  });

  it('shows dirty dot and blocks beforeunload only when there are unsaved changes', async () => {
    const mockEngine = createMockEngine();
    await TestBed.configureTestingModule({
      imports: [AppComponent],
      providers: [{ provide: WasmEngineService, useValue: mockEngine }],
    }).compileComponents();

    const fixture = TestBed.createComponent(AppComponent);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('.dirty-dot')).toBeNull();

    const cleanEvent = new Event('beforeunload', { cancelable: true }) as BeforeUnloadEvent;
    window.dispatchEvent(cleanEvent);
    expect(cleanEvent.defaultPrevented).toBe(false);

    mockEngine.dirty.set(true);
    fixture.detectChanges();
    expect(el.querySelector('.dirty-dot')).not.toBeNull();

    const dirtyEvent = new Event('beforeunload', { cancelable: true }) as BeforeUnloadEvent;
    window.dispatchEvent(dirtyEvent);
    expect(dirtyEvent.defaultPrevented).toBe(true);
  });
});
