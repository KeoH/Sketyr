import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import type {
  ActiveTool,
  BrushPreset,
  ExportFrameState,
  FloatingSelectionState,
  GuidesState,
  LayerState,
  ReferencesState,
  SymmetryState,
} from '../../core/models';
import { WasmEngineService } from '../../core/wasm-engine.service';
import { ViewportComponent } from './viewport.component';

const MOCK_PRESET: BrushPreset = {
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
  scatter: {
    positionJitter: 0.06,
    sizeJitter: 0.08,
    angleJitterRad: 0.35,
  },
  grain: {
    builtinId: 'tooth_paper_fine',
    enabled: true,
    intensity: 0.38,
    scale: 1.25,
  },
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
    camera: signal({ panX: 0, panY: 0, zoom: 1, rotationRad: 0, flipX: false }),
    paper: signal({
      color: '#1e222d',
      colorRgba: [0.12, 0.13, 0.18, 1] as [number, number, number, number],
      grainEnabled: true,
      grainIntensity: 0.12,
      gridEnabled: true,
      gridSpacing: 64,
    }),
    tileRange: signal({ minTx: -1, maxTx: 1, minTy: -1, maxTy: 1 }),
    stats: signal({ schemaVersion: 1, tileSize: 512, layerCount: 1, totalTileCount: 0 }),
    activeTool: signal<ActiveTool>('brush'),
    activePreset: signal<BrushPreset | null>(MOCK_PRESET),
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
    layers: signal<LayerState[]>([]),
    activeLayerIndex: signal(0),
    activeLayer: signal<LayerState | null>(null),
    references: signal<ReferencesState>({ visible: true, aboveLayers: true, items: [] }),
    selectedReferenceId: signal<string | null>(null),
    referenceBitmaps: new Map<string, ImageBitmap>(),
    exportFrames: signal<ExportFrameState[]>([]),
    selectedExportFrameId: signal<string | null>(null),
    renderVersion: signal(0),
    setViewportSize: vi.fn(),
    pan: vi.fn(),
    zoomAt: vi.fn(),
    rotateBy: vi.fn(),
    setRotationSnapped: vi.fn(),
    toggleFlipX: vi.fn(),
    toggleGrid: vi.fn(),
    resetView: vi.fn(),
    setActiveTool: vi.fn(),
    adjustBrushSize: vi.fn(),
    toggleSymmetry: vi.fn(),
    startPlacingSymmetryAxis: vi.fn(),
    cancelPlacingSymmetryAxis: vi.fn(),
    setSymmetryOrigin: vi.fn(),
    setSymmetryAngle: vi.fn(),
    setSymmetryAngleSnapped: vi.fn(),
    setSymmetryFromTwoPoints: vi.fn(),
    toggleSilhouetteTest: vi.fn(),
    applyLassoFill: vi.fn(() => true),
    beginTransformSelection: vi.fn(() => true),
    updateTransformParams: vi.fn(),
    flipTransformX: vi.fn(),
    flipTransformY: vi.fn(),
    commitTransform: vi.fn(() => true),
    cancelTransform: vi.fn(() => true),
    getFloatingSelectionPixelsView: vi.fn(() => null),
    moveHorizontalGuide: vi.fn(),
    updateHeadRuler: vi.fn(),
    beginStroke: vi.fn(() => true),
    pushStrokePoint: vi.fn(),
    endStroke: vi.fn(() => true),
    undo: vi.fn(() => true),
    redo: vi.fn(() => true),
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
    screenToWorld: vi.fn((sx: number, sy: number) => ({ x: sx - 500, y: sy - 300 })),
  };
}

describe('ViewportComponent', () => {
  it('handles keyboard shortcuts for tools, brush size, history, flip, grid, and reset view', async () => {
    const mockEngine = createMockEngine();
    await TestBed.configureTestingModule({
      imports: [ViewportComponent],
      providers: [{ provide: WasmEngineService, useValue: mockEngine }],
    }).compileComponents();

    const fixture = TestBed.createComponent(ViewportComponent);
    fixture.detectChanges();

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'b' }));
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'e' }));
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'l' }));
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 't' }));
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'h' }));
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 's' }));
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'S', shiftKey: true }));
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'v' }));
    window.dispatchEvent(new KeyboardEvent('keydown', { key: '[' }));
    window.dispatchEvent(new KeyboardEvent('keydown', { key: ']' }));
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true }));
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, shiftKey: true }));
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'f' }));
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'g' }));
    window.dispatchEvent(new KeyboardEvent('keydown', { key: '0' }));

    expect(mockEngine.setActiveTool).toHaveBeenCalledWith('brush');
    expect(mockEngine.setActiveTool).toHaveBeenCalledWith('eraser');
    expect(mockEngine.setActiveTool).toHaveBeenCalledWith('lasso_fill');
    expect(mockEngine.setActiveTool).toHaveBeenCalledWith('transform');
    expect(mockEngine.setActiveTool).toHaveBeenCalledWith('pan');
    expect(mockEngine.toggleSymmetry).toHaveBeenCalledTimes(1);
    expect(mockEngine.startPlacingSymmetryAxis).toHaveBeenCalledTimes(1);
    expect(mockEngine.toggleSilhouetteTest).toHaveBeenCalledTimes(1);
    expect(mockEngine.adjustBrushSize).toHaveBeenCalledTimes(2);
    expect(mockEngine.undo).toHaveBeenCalledTimes(1);
    expect(mockEngine.redo).toHaveBeenCalledTimes(1);
    expect(mockEngine.toggleFlipX).toHaveBeenCalledTimes(1);
    expect(mockEngine.toggleGrid).toHaveBeenCalledTimes(1);
    expect(mockEngine.resetView).toHaveBeenCalledTimes(1);
  });

  it('draws a stroke on pointer down/move/up when brush tool is active', async () => {
    const mockEngine = createMockEngine();
    await TestBed.configureTestingModule({
      imports: [ViewportComponent],
      providers: [{ provide: WasmEngineService, useValue: mockEngine }],
    }).compileComponents();

    const fixture = TestBed.createComponent(ViewportComponent);
    fixture.detectChanges();

    const el = fixture.nativeElement.querySelector('.viewport') as HTMLElement;
    el.setPointerCapture = vi.fn();

    const mkPtr = (type: string, init: MouseEventInit & { pointerId: number; pointerType: string; pressure: number }) =>
      Object.assign(new MouseEvent(type, init), {
        pointerId: init.pointerId,
        pointerType: init.pointerType,
        pressure: init.pressure,
        tiltX: 0,
        tiltY: 0,
      });

    el.dispatchEvent(
      mkPtr('pointerdown', {
        button: 0,
        buttons: 1,
        clientX: 120,
        clientY: 90,
        bubbles: true,
        pointerId: 1,
        pointerType: 'mouse',
        pressure: 0.5,
      }),
    );
    el.dispatchEvent(
      mkPtr('pointermove', {
        button: 0,
        buttons: 1,
        clientX: 160,
        clientY: 110,
        bubbles: true,
        pointerId: 1,
        pointerType: 'mouse',
        pressure: 0.5,
      }),
    );
    el.dispatchEvent(
      mkPtr('pointerup', {
        button: 0,
        buttons: 0,
        clientX: 160,
        clientY: 110,
        bubbles: true,
        pointerId: 1,
        pointerType: 'mouse',
        pressure: 0,
      }),
    );

    expect(mockEngine.beginStroke).toHaveBeenCalledTimes(1);
    expect(mockEngine.pushStrokePoint).toHaveBeenCalledTimes(1);
    expect(mockEngine.endStroke).toHaveBeenCalledTimes(1);
  });

  it('zooms at pointer coordinates on wheel events', async () => {
    const mockEngine = createMockEngine();
    await TestBed.configureTestingModule({
      imports: [ViewportComponent],
      providers: [{ provide: WasmEngineService, useValue: mockEngine }],
    }).compileComponents();

    const fixture = TestBed.createComponent(ViewportComponent);
    fixture.detectChanges();

    const el = fixture.nativeElement.querySelector('.viewport') as HTMLElement;
    const wheel = new WheelEvent('wheel', { deltaY: -120, clientX: 200, clientY: 150 });
    el.dispatchEvent(wheel);

    expect(mockEngine.zoomAt).toHaveBeenCalledTimes(1);
    expect(mockEngine.zoomAt.mock.calls[0][0]).toBeGreaterThan(1);
  });
});
