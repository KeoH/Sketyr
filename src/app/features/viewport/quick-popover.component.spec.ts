import { computed, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import type { BrushPreset, HistoryState, LayerState, SymmetryState } from '../../core/models';
import { WasmEngineService } from '../../core/wasm-engine.service';
import { QuickPopoverComponent } from './quick-popover.component';

const MOCK_PRESET: BrushPreset = {
  schemaVersion: 1,
  id: 'builtin.pencil.graphite',
  name: 'Lápiz grafito',
  category: 'sketch',
  tool: 'brush',
  tip: { kind: 'parametric', hardness: 0.65, roundness: 0.82, angleRad: 0.52, followStrokeAngle: false },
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

describe('QuickPopoverComponent', () => {
  it('picks a preset and emits dismiss, and toggles symmetry/blue pencil', async () => {
    const layers = signal<LayerState[]>([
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
    ]);
    const mockEngine = {
      presets: signal<BrushPreset[]>([MOCK_PRESET]),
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
      silhouetteTest: signal(false),
      camera: signal({ panX: 0, panY: 0, zoom: 1, rotationRad: 0, flipX: false }),
      layers,
      activeLayerIndex: signal(0),
      activeLayer: computed(() => layers()[0]),
      history: signal<HistoryState>({
        canUndo: true,
        canRedo: false,
        undoCount: 1,
        redoCount: 0,
        memoryBytes: 100,
      }),
      selectPreset: vi.fn(),
      setBrushSize: vi.fn(),
      setBrushOpacity: vi.fn(),
      toggleSymmetry: vi.fn(),
      toggleSilhouetteTest: vi.fn(),
      toggleFlipX: vi.fn(),
      toggleLayerBluePencil: vi.fn(),
      undo: vi.fn(),
      redo: vi.fn(),
    };

    await TestBed.configureTestingModule({
      imports: [QuickPopoverComponent],
      providers: [{ provide: WasmEngineService, useValue: mockEngine }],
    }).compileComponents();

    const fixture = TestBed.createComponent(QuickPopoverComponent);
    fixture.componentRef.setInput('x', 200);
    fixture.componentRef.setInput('y', 150);
    const dismissed = vi.fn();
    fixture.componentInstance.dismiss.subscribe(dismissed);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    (el.querySelector('.fav-btn') as HTMLButtonElement).click();
    expect(mockEngine.selectPreset).toHaveBeenCalledWith('builtin.pencil.graphite');
    expect(dismissed).toHaveBeenCalledTimes(1);

    const togBtns = el.querySelectorAll<HTMLButtonElement>('.tog-btn');
    togBtns[0].click();
    togBtns[3].click();
    expect(mockEngine.toggleSymmetry).toHaveBeenCalledTimes(1);
    expect(mockEngine.toggleLayerBluePencil).toHaveBeenCalledWith(0);
  });
});
