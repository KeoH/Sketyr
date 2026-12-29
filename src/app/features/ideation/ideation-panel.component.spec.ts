import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import type { GuidesState, SymmetryState } from '../../core/models';
import { WasmEngineService } from '../../core/wasm-engine.service';
import { IdeationPanelComponent } from './ideation-panel.component';

describe('IdeationPanelComponent', () => {
  it('toggles symmetry, switches mode, toggles silhouette test, and adds head rulers', async () => {
    const mockEngine = {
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
      toggleSymmetry: vi.fn(),
      setSymmetryEnabled: vi.fn(),
      setSymmetryMode: vi.fn(),
      setSymmetryRadialSegments: vi.fn(),
      setSymmetryKaleidoscope: vi.fn(),
      setSymmetryAngle: vi.fn(),
      startPlacingSymmetryAxis: vi.fn(),
      cancelPlacingSymmetryAxis: vi.fn(),
      centerSymmetryInView: vi.fn(),
      toggleSilhouetteTest: vi.fn(),
      setGuidesVisible: vi.fn(),
      addHeadRulerPreset: vi.fn(),
      updateHeadRuler: vi.fn(),
      removeHeadRuler: vi.fn(),
      addHorizontalGuide: vi.fn(),
      addBodyProportionPreset: vi.fn(),
      removeHorizontalGuide: vi.fn(),
      clearGuides: vi.fn(),
    };

    await TestBed.configureTestingModule({
      imports: [IdeationPanelComponent],
      providers: [{ provide: WasmEngineService, useValue: mockEngine }],
    }).compileComponents();

    const fixture = TestBed.createComponent(IdeationPanelComponent);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    (el.querySelector('.pill-toggle') as HTMLButtonElement).click();
    expect(mockEngine.toggleSymmetry).toHaveBeenCalledTimes(1);

    const modeButtons = el.querySelectorAll<HTMLButtonElement>('.mode-btn');
    modeButtons[1].click();
    expect(mockEngine.setSymmetryMode).toHaveBeenCalledWith('radial');

    const rulerButtons = el.querySelectorAll<HTMLButtonElement>('.btn-row.four .panel-btn');
    rulerButtons[2].click(); // 7c
    expect(mockEngine.addHeadRulerPreset).toHaveBeenCalledWith(7);
  });
});
