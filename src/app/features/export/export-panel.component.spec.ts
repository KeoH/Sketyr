import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import type { ExportFrameState } from '../../core/models';
import { ProjectIoService } from '../../core/project-io.service';
import { WasmEngineService } from '../../core/wasm-engine.service';
import { WindowService } from '../../core/window.service';
import { ExportPanelComponent } from './export-panel.component';

describe('ExportPanelComponent', () => {
  it('renders frame presets, lists export frames, and invokes batch export', async () => {
    const frames = signal<ExportFrameState[]>([
      { id: 'frm_1', name: 'turnaround', preset: 'turnaround_3_1', x: -1200, y: -400, width: 2400, height: 800 },
    ]);
    const mockEngine = {
      exportFrames: frames,
      selectedExportFrameId: signal<string | null>('frm_1'),
      addExportFramePreset: vi.fn(),
      updateExportFrame: vi.fn(),
      removeExportFrame: vi.fn(),
      selectExportFrame: vi.fn(),
    };
    const mockIo = {
      currentFilePath: signal<string | null>(null),
      statusMessage: signal<string | null>(null),
      statusError: signal(false),
      busy: signal(false),
      newProject: vi.fn(),
      openProject: vi.fn(),
      saveProject: vi.fn(),
      exportCompositePng: vi.fn(),
      exportBatchFrames: vi.fn(),
      exportSeparateLayers: vi.fn(),
      copyToClipboard: vi.fn(),
    };

    await TestBed.configureTestingModule({
      imports: [ExportPanelComponent],
      providers: [
        { provide: WasmEngineService, useValue: mockEngine },
        { provide: ProjectIoService, useValue: mockIo },
        { provide: WindowService, useValue: { isTauri: true } },
      ],
    }).compileComponents();

    const fixture = TestBed.createComponent(ExportPanelComponent);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelectorAll('.frame-item').length).toBe(1);

    const buttons = Array.from(el.querySelectorAll<HTMLButtonElement>('button'));
    buttons.find((b) => b.textContent?.includes('Turnaround 3:1'))?.click();
    expect(mockEngine.addExportFramePreset).toHaveBeenCalledWith('turnaround_3_1');

    buttons.find((b) => b.textContent?.includes('Exportar lote'))?.click();
    expect(mockIo.exportBatchFrames).toHaveBeenCalledTimes(1);
  });
});
