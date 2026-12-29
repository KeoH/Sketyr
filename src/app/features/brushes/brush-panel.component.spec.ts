import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import type { ActiveTool, BrushPreset } from '../../core/models';
import { WasmEngineService } from '../../core/wasm-engine.service';
import { BrushPanelComponent } from './brush-panel.component';

const GRAPHITE_PRESET: BrushPreset = {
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

const ERASER_PRESET: BrushPreset = {
  ...structuredClone(GRAPHITE_PRESET),
  id: 'builtin.eraser.hard',
  name: 'Goma dura',
  category: 'eraser',
  tool: 'eraser',
};

describe('BrushPanelComponent', () => {
  it('renders presets, selects preset, and updates stroke sliders', async () => {
    const mockEngine = {
      activeTool: signal<ActiveTool>('brush'),
      presets: signal<BrushPreset[]>([GRAPHITE_PRESET, ERASER_PRESET]),
      activePreset: signal<BrushPreset | null>(GRAPHITE_PRESET),
      brushColor: signal('#e6edf3'),
      selectPreset: vi.fn(),
      setBrushColorHex: vi.fn(),
      setBrushSize: vi.fn(),
      setBrushOpacity: vi.fn(),
      setBrushFlow: vi.fn(),
      setBrushStabilizer: vi.fn(),
      updateActivePreset: vi.fn(),
      createNewPreset: vi.fn(),
      duplicateActivePreset: vi.fn(),
      deletePreset: vi.fn(),
      resetBuiltinPresets: vi.fn(),
      importPresetJson: vi.fn(() => ({ ok: true as const, id: 'custom.1' })),
      exportActivePresetJson: vi.fn(() => '{}'),
    };

    await TestBed.configureTestingModule({
      imports: [BrushPanelComponent],
      providers: [{ provide: WasmEngineService, useValue: mockEngine }],
    }).compileComponents();

    const fixture = TestBed.createComponent(BrushPanelComponent);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const options = el.querySelectorAll<HTMLButtonElement>('.preset-item');
    expect(options.length).toBe(2);
    expect(options[0].querySelector('.preset-kind app-icon svg')).not.toBeNull();
    expect(options[1].querySelector('.preset-kind app-icon svg')).not.toBeNull();

    const actionBtns = Array.from(el.querySelectorAll<HTMLButtonElement>('.preset-actions .action-btn'));
    expect(actionBtns.length).toBe(5);
    for (const btn of actionBtns) {
      expect(btn.querySelector('app-icon svg')).not.toBeNull();
      expect(btn.getAttribute('title')).toBeTruthy();
      expect(btn.getAttribute('aria-label')).toBeTruthy();
    }

    options[1].click();
    expect(mockEngine.selectPreset).toHaveBeenCalledWith('builtin.eraser.hard');

    const sizeInput = el.querySelector('#brush-size') as HTMLInputElement;
    sizeInput.value = '24';
    sizeInput.dispatchEvent(new Event('input'));
    expect(mockEngine.setBrushSize).toHaveBeenCalledWith(24);
  });
});
