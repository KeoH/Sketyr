import { computed, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import type { LayerState, ReferencesState } from '../../core/models';
import { WasmEngineService } from '../../core/wasm-engine.service';
import { LayersPanelComponent } from './layers-panel.component';

const BASE_LAYER: LayerState = {
  uid: 1,
  id: 'lyr_1',
  name: 'Silueta base',
  alphaLock: false,
  visible: true,
  locked: false,
  opacity: 1,
  blendMode: 'normal',
  clippingMask: false,
  bluePencilTint: { enabled: false, color: '#2f7de1', strength: 1 },
  tileCount: 1,
};

const TOP_LAYER: LayerState = {
  uid: 2,
  id: 'lyr_2',
  name: 'Encaje',
  alphaLock: false,
  visible: true,
  locked: false,
  opacity: 0.7,
  blendMode: 'multiply',
  clippingMask: true,
  bluePencilTint: { enabled: true, color: '#2f7de1', strength: 0.85 },
  tileCount: 2,
};

describe('LayersPanelComponent', () => {
  it('renders layers top-down, adds layer, toggles flags, and displays references', async () => {
    const layers = signal<LayerState[]>([BASE_LAYER, TOP_LAYER]);
    const activeIdx = signal(1);
    const mockEngine = {
      layers,
      activeLayerIndex: activeIdx,
      activeLayer: computed(() => layers()[activeIdx()] ?? null),
      references: signal<ReferencesState>({ visible: true, aboveLayers: true, items: [] }),
      selectedReferenceId: signal<string | null>(null),
      selectLayer: vi.fn(),
      addLayer: vi.fn(),
      duplicateLayer: vi.fn(),
      deleteLayer: vi.fn(),
      reorderLayer: vi.fn(),
      mergeLayerDown: vi.fn(),
      setLayerName: vi.fn(),
      setLayerVisible: vi.fn(),
      setLayerLocked: vi.fn(),
      setLayerOpacity: vi.fn(),
      setLayerBlendMode: vi.fn(),
      toggleLayerAlphaLock: vi.fn(),
      toggleLayerClippingMask: vi.fn(),
      toggleLayerBluePencil: vi.fn(),
      setLayerBluePencil: vi.fn(),
      importReferenceFiles: vi.fn(),
      selectReference: vi.fn(),
      setReferencesVisible: vi.fn(),
      setReferencesAboveLayers: vi.fn(),
      setReferenceOpacity: vi.fn(),
      toggleReferenceFlipX: vi.fn(),
      toggleReferenceLocked: vi.fn(),
      toggleReferenceVisible: vi.fn(),
      removeReference: vi.fn(),
    };

    await TestBed.configureTestingModule({
      imports: [LayersPanelComponent],
      providers: [{ provide: WasmEngineService, useValue: mockEngine }],
    }).compileComponents();

    const fixture = TestBed.createComponent(LayersPanelComponent);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const items = el.querySelectorAll('.layer-item');
    expect(items.length).toBe(2);
    // Top-down order puts Encaje first
    expect(items[0].textContent).toContain('Encaje');
    expect(items[1].textContent).toContain('Silueta base');

    (el.querySelector('button[title="Añadir capa"]') as HTMLButtonElement).click();
    expect(mockEngine.addLayer).toHaveBeenCalledTimes(1);

    const bpBtn = el.querySelector('.flag-btn.bp') as HTMLButtonElement;
    expect(bpBtn.querySelector('app-icon svg')).not.toBeNull();
    const flagBtns = Array.from(el.querySelectorAll<HTMLButtonElement>('.flag-btn'));
    expect(flagBtns.length).toBe(4);
    for (const btn of flagBtns) {
      expect(btn.querySelector('app-icon svg')).not.toBeNull();
      expect(btn.getAttribute('title')).toBeTruthy();
      expect(btn.getAttribute('aria-label')).toBeTruthy();
      expect(btn.textContent?.trim()).toBe('');
    }

    bpBtn.click();
    expect(mockEngine.toggleLayerBluePencil).toHaveBeenCalledWith(1);
  });
});
