import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { ProjectIoService } from './project-io.service';
import { UnsavedGuardService } from './unsaved-guard.service';
import { WasmEngineService } from './wasm-engine.service';
import { WindowService } from './window.service';

describe('ProjectIoService', () => {
  it('opens web .sketyr file and blocks newProject when unsaved guard cancels', async () => {
    const mockEngine = {
      dirty: signal(true),
      documentName: signal('boceto.sketyr'),
      exportFrames: signal([]),
      layers: signal([]),
      exportSketyrBytes: vi.fn(() => new Uint8Array([1, 2, 3])),
      loadSketyrBytes: vi.fn(async () => {}),
      newDocument: vi.fn(),
      markSaved: vi.fn(),
      setDocumentName: vi.fn(),
      getContentBounds: vi.fn(() => null),
      exportRegionPng: vi.fn(() => null),
      exportLayerPng: vi.fn(() => null),
    };
    const mockGuard = {
      confirmIfNeeded: vi.fn(async () => false),
    };

    await TestBed.configureTestingModule({
      providers: [
        ProjectIoService,
        { provide: WasmEngineService, useValue: mockEngine },
        { provide: UnsavedGuardService, useValue: mockGuard },
        { provide: WindowService, useValue: { isTauri: false } },
      ],
    }).compileComponents();

    const service = TestBed.inject(ProjectIoService);
    expect(await service.newProject()).toBe(false);
    expect(mockEngine.newDocument).not.toHaveBeenCalled();

    // Allow open to proceed
    mockGuard.confirmIfNeeded.mockResolvedValueOnce(true);
    const fakeFile = {
      name: 'personaje.sketyr',
      arrayBuffer: async () => new Uint8Array([80, 75, 3, 4]).buffer,
    } as unknown as File;
    expect(await service.openProject(fakeFile)).toBe(true);
    expect(mockEngine.loadSketyrBytes).toHaveBeenCalledTimes(1);
    expect(service.statusMessage()).toContain('personaje.sketyr');
  });
});
