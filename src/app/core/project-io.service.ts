import { Injectable, inject, signal } from '@angular/core';
import type { AutosaveMeta, ContentBounds } from './models';
import { UnsavedGuardService } from './unsaved-guard.service';
import { WasmEngineService } from './wasm-engine.service';
import { WindowService } from './window.service';

export interface PngExportOptions {
  includePaper: boolean;
  applyBluePencil: boolean;
}

const AUTOSAVE_INTERVAL_MS = 60_000;

function baseName(path: string): string {
  const parts = path.split(/[\\/]/);
  return parts[parts.length - 1] || path;
}

function downloadBytes(bytes: Uint8Array, fileName: string, mime: string): void {
  const copy = new Uint8Array(bytes);
  const blob = new Blob([copy], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  URL.revokeObjectURL(url);
}

@Injectable({ providedIn: 'root' })
export class ProjectIoService {
  private readonly engine = inject(WasmEngineService);
  private readonly windowService = inject(WindowService);
  private readonly unsavedGuard = inject(UnsavedGuardService);

  private autosaveTimer: ReturnType<typeof setInterval> | null = null;

  readonly currentFilePath = signal<string | null>(null);
  readonly recoveryMeta = signal<AutosaveMeta | null>(null);
  readonly statusMessage = signal<string | null>(null);
  readonly statusError = signal(false);
  readonly busy = signal(false);

  async initAutosave(checkRecovery = true): Promise<void> {
    if (!this.windowService.isTauri) return;
    if (checkRecovery) {
      try {
        const { invoke } = await import('@tauri-apps/api/core');
        const meta = await invoke<AutosaveMeta | null>('autosave_check');
        if (meta) {
          this.recoveryMeta.set(meta);
        }
      } catch {
        // Ignore outside Tauri runtime
      }
    }

    if (this.autosaveTimer) {
      clearInterval(this.autosaveTimer);
    }
    this.autosaveTimer = setInterval(() => {
      if (this.engine.dirty() && !this.busy()) {
        void this.writeAutosaveNow();
      }
    }, AUTOSAVE_INTERVAL_MS);
  }

  async openStartupFileIfPresent(): Promise<boolean> {
    if (!this.windowService.isTauri) return false;
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      const path = await invoke<string | null>('take_startup_file');
      if (!path) return false;
      return await this.openProjectFromPath(path, true);
    } catch {
      return false;
    }
  }

  async openProjectFromPath(path: string, skipConfirm = false): Promise<boolean> {
    if (!this.windowService.isTauri) return false;
    if (!skipConfirm) {
      const ok = await this.unsavedGuard.confirmIfNeeded('abrir otro proyecto', true, () =>
        this.saveProject(false),
      );
      if (!ok) return false;
    }

    this.busy.set(true);
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      const raw = await invoke<number[]>('open_sketyr_file', { path });
      await this.engine.loadSketyrBytes(new Uint8Array(raw), baseName(path));
      this.currentFilePath.set(path);
      await this.clearAutosave();
      this.setStatus(`Abierto: ${baseName(path)}`, false);
      return true;
    } catch (err) {
      this.setStatus(err instanceof Error ? err.message : String(err), true);
      return false;
    } finally {
      this.busy.set(false);
    }
  }

  stopAutosave(): void {
    if (this.autosaveTimer) {
      clearInterval(this.autosaveTimer);
      this.autosaveTimer = null;
    }
  }

  async writeAutosaveNow(): Promise<void> {
    if (!this.windowService.isTauri || !this.engine.dirty()) return;
    const bytes = this.engine.exportSketyrBytes();
    if (!bytes) return;
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      await invoke('autosave_write', {
        projectName: this.engine.documentName(),
        bytes: Array.from(bytes),
      });
    } catch {
      // Silent best-effort background autosave
    }
  }

  async recoverAutosave(): Promise<boolean> {
    if (!this.windowService.isTauri) return false;
    this.busy.set(true);
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      const raw = await invoke<number[]>('autosave_load');
      const meta = this.recoveryMeta();
      await this.engine.loadSketyrBytes(new Uint8Array(raw), meta?.projectName);
      this.recoveryMeta.set(null);
      this.setStatus('Auto-guardado recuperado.', false);
      return true;
    } catch (err) {
      this.setStatus(err instanceof Error ? err.message : String(err), true);
      return false;
    } finally {
      this.busy.set(false);
    }
  }

  async dismissAutosave(): Promise<void> {
    this.recoveryMeta.set(null);
    await this.clearAutosave();
  }

  async clearAutosave(): Promise<void> {
    if (!this.windowService.isTauri) return;
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      await invoke('autosave_clear');
    } catch {
      // Ignore
    }
  }

  async newProject(): Promise<boolean> {
    const ok = await this.unsavedGuard.confirmIfNeeded('crear un nuevo boceto', true, () =>
      this.saveProject(false),
    );
    if (!ok) return false;
    this.currentFilePath.set(null);
    this.engine.newDocument('Sin título');
    await this.clearAutosave();
    this.setStatus('Nuevo boceto creado.', false);
    return true;
  }

  async openProject(webFile?: File): Promise<boolean> {
    const ok = await this.unsavedGuard.confirmIfNeeded('abrir otro proyecto', true, () =>
      this.saveProject(false),
    );
    if (!ok) return false;

    this.busy.set(true);
    try {
      if (this.windowService.isTauri && !webFile) {
        const { open } = await import('@tauri-apps/plugin-dialog');
        const { invoke } = await import('@tauri-apps/api/core');
        const selected = await open({
          multiple: false,
          directory: false,
          filters: [{ name: 'Proyecto Sketyr', extensions: ['sketyr'] }],
        });
        if (!selected || Array.isArray(selected)) return false;

        const raw = await invoke<number[]>('open_sketyr_file', { path: selected });
        await this.engine.loadSketyrBytes(new Uint8Array(raw), baseName(selected));
        this.currentFilePath.set(selected);
        await this.clearAutosave();
        this.setStatus(`Abierto: ${baseName(selected)}`, false);
        return true;
      }

      if (webFile) {
        const bytes = new Uint8Array(await webFile.arrayBuffer());
        await this.engine.loadSketyrBytes(bytes, webFile.name);
        this.currentFilePath.set(null);
        this.setStatus(`Abierto: ${webFile.name}`, false);
        return true;
      }

      return false;
    } catch (err) {
      this.setStatus(err instanceof Error ? err.message : String(err), true);
      return false;
    } finally {
      this.busy.set(false);
    }
  }

  async saveProject(saveAs = false): Promise<boolean> {
    this.busy.set(true);
    try {
      const bytes = this.engine.exportSketyrBytes();
      if (!bytes) return false;

      if (this.windowService.isTauri) {
        const { invoke } = await import('@tauri-apps/api/core');
        let path = saveAs ? null : this.currentFilePath();
        if (!path) {
          const { save } = await import('@tauri-apps/plugin-dialog');
          path = await save({
            defaultPath: this.engine.documentName(),
            filters: [{ name: 'Proyecto Sketyr', extensions: ['sketyr'] }],
          });
          if (!path) return false;
          if (!path.toLowerCase().endsWith('.sketyr')) {
            path = `${path}.sketyr`;
          }
        }
        await invoke('save_sketyr_file', { path, bytes: Array.from(bytes) });
        this.currentFilePath.set(path);
        this.engine.setDocumentName(baseName(path));
        this.engine.markSaved();
        await this.clearAutosave();
        this.setStatus(`Guardado: ${baseName(path)}`, false);
        return true;
      }

      downloadBytes(bytes, this.engine.documentName(), 'application/zip');
      this.engine.markSaved();
      this.setStatus('Archivo .sketyr descargado.', false);
      return true;
    } catch (err) {
      this.setStatus(err instanceof Error ? err.message : String(err), true);
      return false;
    } finally {
      this.busy.set(false);
    }
  }

  private resolveTargetRegion(frameId?: string): { name: string; bounds: ContentBounds } | null {
    if (frameId) {
      const f = this.engine.exportFrames().find((item) => item.id === frameId);
      if (f) {
        return {
          name: f.name,
          bounds: { x: Math.round(f.x), y: Math.round(f.y), width: f.width, height: f.height },
        };
      }
    }
    const content = this.engine.getContentBounds();
    if (!content) return null;
    const stem = this.engine.documentName().replace(/\.sketyr$/i, '');
    return { name: stem || 'sketyr-export', bounds: content };
  }

  async exportCompositePng(options: PngExportOptions, frameId?: string): Promise<boolean> {
    const target = this.resolveTargetRegion(frameId);
    if (!target) {
      this.setStatus('No hay contenido visible para exportar.', true);
      return false;
    }

    const png = this.engine.exportRegionPng(
      target.bounds.x,
      target.bounds.y,
      target.bounds.width,
      target.bounds.height,
      options.includePaper,
      options.applyBluePencil,
    );
    if (!png) return false;

    const defaultFile = `${target.name}.png`;
    this.busy.set(true);
    try {
      if (this.windowService.isTauri) {
        const { save } = await import('@tauri-apps/plugin-dialog');
        const { invoke } = await import('@tauri-apps/api/core');
        const path = await save({
          defaultPath: defaultFile,
          filters: [{ name: 'Imagen PNG', extensions: ['png'] }],
        });
        if (!path) return false;
        await invoke('export_png_file', { path, pngBytes: Array.from(png) });
        this.setStatus(`Exportado: ${baseName(path)}`, false);
        return true;
      }

      downloadBytes(png, defaultFile, 'image/png');
      this.setStatus(`Descargado: ${defaultFile}`, false);
      return true;
    } catch (err) {
      this.setStatus(err instanceof Error ? err.message : String(err), true);
      return false;
    } finally {
      this.busy.set(false);
    }
  }

  async exportBatchFrames(options: PngExportOptions): Promise<boolean> {
    const frames = this.engine.exportFrames();
    if (frames.length === 0) {
      this.setStatus('Crea al menos un marco de exportación.', true);
      return false;
    }

    const files: Array<{ fileName: string; pngBytes: number[] }> = [];
    for (const f of frames) {
      const png = this.engine.exportRegionPng(
        Math.round(f.x),
        Math.round(f.y),
        f.width,
        f.height,
        options.includePaper,
        options.applyBluePencil,
      );
      if (png) {
        files.push({ fileName: `${f.name}.png`, pngBytes: Array.from(png) });
      }
    }
    if (files.length === 0) return false;

    this.busy.set(true);
    try {
      if (this.windowService.isTauri) {
        const { open } = await import('@tauri-apps/plugin-dialog');
        const { invoke } = await import('@tauri-apps/api/core');
        const dir = await open({ directory: true, multiple: false });
        if (!dir || Array.isArray(dir)) return false;
        const written = await invoke<string[]>('export_png_batch', { dirPath: dir, files });
        this.setStatus(`Exportados ${written.length} marcos PNG.`, false);
        return true;
      }

      for (const f of files) {
        downloadBytes(new Uint8Array(f.pngBytes), f.fileName, 'image/png');
      }
      this.setStatus(`Descargados ${files.length} marcos PNG.`, false);
      return true;
    } catch (err) {
      this.setStatus(err instanceof Error ? err.message : String(err), true);
      return false;
    } finally {
      this.busy.set(false);
    }
  }

  async exportSeparateLayers(options: PngExportOptions, frameId?: string): Promise<boolean> {
    const target = this.resolveTargetRegion(frameId);
    if (!target) {
      this.setStatus('No hay contenido visible para exportar capas.', true);
      return false;
    }

    const layers = this.engine.layers();
    const files: Array<{ fileName: string; pngBytes: number[] }> = [];
    for (let i = 0; i < layers.length; i++) {
      const layer = layers[i];
      if (!layer.visible || layer.opacity <= 0) continue;
      const png = this.engine.exportLayerPng(
        i,
        target.bounds.x,
        target.bounds.y,
        target.bounds.width,
        target.bounds.height,
        options.applyBluePencil,
      );
      if (png) {
        const prefix = String(i + 1).padStart(2, '0');
        files.push({ fileName: `${prefix}_${layer.name}.png`, pngBytes: Array.from(png) });
      }
    }
    if (files.length === 0) return false;

    this.busy.set(true);
    try {
      if (this.windowService.isTauri) {
        const { open } = await import('@tauri-apps/plugin-dialog');
        const { invoke } = await import('@tauri-apps/api/core');
        const dir = await open({ directory: true, multiple: false });
        if (!dir || Array.isArray(dir)) return false;
        const written = await invoke<string[]>('export_png_batch', { dirPath: dir, files });
        this.setStatus(`Exportadas ${written.length} capas PNG.`, false);
        return true;
      }

      for (const f of files) {
        downloadBytes(new Uint8Array(f.pngBytes), f.fileName, 'image/png');
      }
      this.setStatus(`Descargadas ${files.length} capas PNG.`, false);
      return true;
    } catch (err) {
      this.setStatus(err instanceof Error ? err.message : String(err), true);
      return false;
    } finally {
      this.busy.set(false);
    }
  }

  async copyToClipboard(options: PngExportOptions, frameId?: string): Promise<boolean> {
    const target = this.resolveTargetRegion(frameId);
    if (!target) {
      this.setStatus('No hay contenido visible para copiar.', true);
      return false;
    }
    const png = this.engine.exportRegionPng(
      target.bounds.x,
      target.bounds.y,
      target.bounds.width,
      target.bounds.height,
      options.includePaper,
      options.applyBluePencil,
    );
    if (!png) return false;

    try {
      if (this.windowService.isTauri) {
        try {
          const { invoke } = await import('@tauri-apps/api/core');
          await invoke('clipboard_copy_png', { pngBytes: Array.from(png) });
          this.setStatus('Imagen copiada al portapapeles.', false);
          return true;
        } catch {
          // Fall back to Web Clipboard API below
        }
      }

      if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
        const copy = new Uint8Array(png);
        await navigator.clipboard.write([
          new ClipboardItem({ 'image/png': new Blob([copy], { type: 'image/png' }) }),
        ]);
        this.setStatus('Imagen copiada al portapapeles.', false);
        return true;
      }

      this.setStatus('Portapapeles de imagen no disponible en este entorno.', true);
      return false;
    } catch (err) {
      this.setStatus(err instanceof Error ? err.message : String(err), true);
      return false;
    }
  }

  private setStatus(message: string, isError: boolean): void {
    this.statusMessage.set(message);
    this.statusError.set(isError);
  }
}
