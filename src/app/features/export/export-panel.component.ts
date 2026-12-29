import { Component, ElementRef, inject, signal, viewChild } from '@angular/core';
import { EXPORT_FRAME_PRESETS, type ExportFrameState } from '../../core/models';
import { ProjectIoService } from '../../core/project-io.service';
import { WasmEngineService } from '../../core/wasm-engine.service';
import { WindowService } from '../../core/window.service';
import { IconComponent } from '../../shared/icon.component';

@Component({
  selector: 'app-export-panel',
  imports: [IconComponent],
  template: `
    <div class="export-panel">
      <section class="panel-section">
        <div class="section-title">Proyecto .sketyr</div>
        <div class="btn-grid">
          <button type="button" class="panel-btn" (click)="projectIo.newProject()">Nuevo</button>
          <button type="button" class="panel-btn" (click)="triggerOpen()">Abrir</button>
          <button type="button" class="panel-btn primary" (click)="projectIo.saveProject(false)">
            Guardar
          </button>
          <button type="button" class="panel-btn" (click)="projectIo.saveProject(true)">
            Guardar como
          </button>
        </div>
        <input
          #openInput
          type="file"
          accept=".sketyr,application/zip"
          class="hidden-file"
          (change)="onWebOpenFile($event)"
        />
        @if (projectIo.currentFilePath(); as path) {
          <div class="path-hint mono" [title]="path">{{ path }}</div>
        }
        @if (projectIo.statusMessage(); as msg) {
          <div class="status-msg" [class.error]="projectIo.statusError()">{{ msg }}</div>
        }
      </section>

      <section class="panel-section">
        <div class="section-title">Marcos de exportación</div>
        <div class="btn-grid">
          @for (p of framePresets; track p.id) {
            <button type="button" class="panel-btn" (click)="engine.addExportFramePreset(p.id)">
              + {{ p.label }}
            </button>
          }
        </div>

        @if (engine.exportFrames().length > 0) {
          <div class="frame-list">
            @for (frame of engine.exportFrames(); track frame.id) {
              <div
                class="frame-item"
                [class.active]="engine.selectedExportFrameId() === frame.id"
                (click)="engine.selectExportFrame(frame.id)"
              >
                <div class="frame-head">
                  <input
                    type="text"
                    class="frame-name"
                    [value]="frame.name"
                    (click)="$event.stopPropagation()"
                    (change)="onFrameName(frame, $event)"
                  />
                  <button
                    type="button"
                    class="del-btn"
                    title="Eliminar marco"
                    aria-label="Eliminar marco"
                    (click)="removeFrame(frame.id, $event)"
                  >
                    <app-icon name="trash" [size]="12" />
                  </button>
                </div>
                <div class="frame-dims" (click)="$event.stopPropagation()">
                  <input
                    type="number"
                    min="16"
                    max="8192"
                    [value]="frame.width"
                    aria-label="Ancho del marco"
                    (change)="onFrameDim(frame, 'width', $event)"
                  />
                  <span>×</span>
                  <input
                    type="number"
                    min="16"
                    max="8192"
                    [value]="frame.height"
                    aria-label="Alto del marco"
                    (change)="onFrameDim(frame, 'height', $event)"
                  />
                  <button
                    type="button"
                    class="mini-export"
                    title="Exportar este marco a PNG"
                    aria-label="Exportar este marco a PNG"
                    (click)="exportSingle(frame.id)"
                  >
                    <app-icon name="export" [size]="13" />
                  </button>
                </div>
              </div>
            }
          </div>
        } @else {
          <p class="empty-hint">
            Sin marcos definidos: se exportará el contenido visible completo.
          </p>
        }
      </section>

      <section class="panel-section">
        <div class="section-title">Opciones y salida PNG</div>
        <label class="toggle-row">
          <span>Incluir fondo de papel</span>
          <input
            type="checkbox"
            [checked]="includePaper()"
            (change)="includePaper.set($any($event.target).checked)"
          />
        </label>
        <label class="toggle-row">
          <span>Conservar tinte Blue Pencil</span>
          <input
            type="checkbox"
            [checked]="applyBluePencil()"
            (change)="applyBluePencil.set($any($event.target).checked)"
          />
        </label>

        <button
          type="button"
          class="panel-btn full primary"
          [disabled]="projectIo.busy()"
          (click)="exportActive()"
        >
          Exportar PNG {{ engine.selectedExportFrameId() ? '(marco)' : '(todo)' }}
        </button>
        <button
          type="button"
          class="panel-btn full"
          [disabled]="projectIo.busy() || engine.exportFrames().length === 0"
          (click)="exportBatch()"
        >
          Exportar lote de marcos
        </button>
        <button
          type="button"
          class="panel-btn full"
          [disabled]="projectIo.busy()"
          (click)="exportLayers()"
        >
          Capas separadas (Animatron)
        </button>
        <button
          type="button"
          class="panel-btn full"
          [disabled]="projectIo.busy()"
          (click)="copyActive()"
        >
          Copiar al portapapeles
        </button>
      </section>
    </div>
  `,
  styles: `
    .export-panel {
      display: flex;
      flex-direction: column;
      gap: 10px;
    }

    .panel-section {
      padding: 9px 10px;
      border-radius: var(--radius-md);
      background: var(--bg-surface);
      border: 1px solid var(--border-subtle);
      display: flex;
      flex-direction: column;
      gap: 8px;
    }

    .section-title {
      font-size: 10.5px;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      color: var(--text-muted);
    }

    .btn-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 5px;
    }

    .panel-btn {
      height: 25px;
      padding: 0 7px;
      border-radius: var(--radius-sm);
      border: 1px solid var(--border-strong);
      background: var(--bg-input);
      color: var(--text-primary);
      font-size: 10.5px;
    }

    .panel-btn:hover:not(:disabled) {
      background: var(--bg-surface-hover);
      border-color: var(--accent-border);
    }

    .panel-btn.primary {
      background: var(--accent-dim);
      border-color: var(--accent-border);
      color: var(--accent);
      font-weight: 500;
    }

    .panel-btn.full {
      width: 100%;
    }

    .hidden-file {
      display: none;
    }

    .path-hint {
      font-size: 9.5px;
      color: var(--text-muted);
      word-break: break-all;
    }

    .status-msg {
      font-size: 10.5px;
      color: var(--accent);
    }

    .status-msg.error {
      color: #fecaca;
    }

    .frame-list {
      display: flex;
      flex-direction: column;
      gap: 5px;
      max-height: 180px;
      overflow-y: auto;
    }

    .frame-item {
      padding: 6px;
      border-radius: var(--radius-sm);
      border: 1px solid transparent;
      background: var(--bg-input);
      display: flex;
      flex-direction: column;
      gap: 5px;
      cursor: pointer;
    }

    .frame-item.active {
      border-color: rgba(16, 185, 129, 0.55);
      background: rgba(16, 185, 129, 0.1);
    }

    .frame-head {
      display: flex;
      align-items: center;
      gap: 4px;
    }

    .frame-name {
      flex: 1;
      height: 22px;
      padding: 0 5px;
      border-radius: 3px;
      border: 1px solid var(--border-subtle);
      background: var(--bg-panel);
      color: var(--text-primary);
      font-size: 10.5px;
    }

    .frame-dims {
      display: grid;
      grid-template-columns: 1fr auto 1fr auto;
      align-items: center;
      gap: 4px;
      font-size: 10px;
      color: var(--text-muted);
    }

    .frame-dims input {
      width: 100%;
      height: 21px;
      padding: 0 4px;
      border-radius: 3px;
      border: 1px solid var(--border-subtle);
      background: var(--bg-panel);
      color: var(--text-primary);
      font-family: var(--font-mono);
      font-size: 10px;
    }

    .mini-export {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      height: 22px;
      width: 26px;
      padding: 0;
      border-radius: 3px;
      border: 1px solid rgba(16, 185, 129, 0.45);
      background: rgba(16, 185, 129, 0.14);
      color: #6ee7b7;
    }

    .del-btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 20px;
      height: 20px;
      border: none;
      border-radius: 3px;
      background: transparent;
      color: var(--text-muted);
      padding: 0;
    }

    .del-btn:hover {
      background: var(--danger-dim);
      color: #fecaca;
    }

    .toggle-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      font-size: 11px;
      color: var(--text-secondary);
      cursor: pointer;
    }

    .toggle-row input {
      accent-color: var(--accent);
    }

    .empty-hint {
      margin: 0;
      font-size: 10.5px;
      color: var(--text-muted);
      line-height: 1.4;
    }

    .mono {
      font-family: var(--font-mono);
    }
  `,
})
export class ExportPanelComponent {
  readonly engine = inject(WasmEngineService);
  readonly projectIo = inject(ProjectIoService);
  private readonly windowService = inject(WindowService);

  readonly framePresets = EXPORT_FRAME_PRESETS;
  readonly includePaper = signal(false);
  readonly applyBluePencil = signal(true);

  private readonly openInputRef = viewChild<ElementRef<HTMLInputElement>>('openInput');

  triggerOpen(): void {
    if (this.windowService.isTauri) {
      void this.projectIo.openProject();
    } else {
      this.openInputRef()?.nativeElement.click();
    }
  }

  async onWebOpenFile(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (file) {
      await this.projectIo.openProject(file);
    }
  }

  onFrameName(frame: ExportFrameState, event: Event): void {
    const name = (event.target as HTMLInputElement).value;
    this.engine.updateExportFrame(frame.id, name, frame.x, frame.y, frame.width, frame.height);
  }

  onFrameDim(frame: ExportFrameState, key: 'width' | 'height', event: Event): void {
    const val = Number((event.target as HTMLInputElement).value);
    const width = key === 'width' ? val : frame.width;
    const height = key === 'height' ? val : frame.height;
    this.engine.updateExportFrame(frame.id, frame.name, frame.x, frame.y, width, height);
  }

  removeFrame(id: string, event: Event): void {
    event.stopPropagation();
    this.engine.removeExportFrame(id);
  }

  exportSingle(frameId: string): void {
    void this.projectIo.exportCompositePng(this.options(), frameId);
  }

  exportActive(): void {
    void this.projectIo.exportCompositePng(
      this.options(),
      this.engine.selectedExportFrameId() ?? undefined,
    );
  }

  exportBatch(): void {
    void this.projectIo.exportBatchFrames(this.options());
  }

  exportLayers(): void {
    void this.projectIo.exportSeparateLayers(
      this.options(),
      this.engine.selectedExportFrameId() ?? undefined,
    );
  }

  copyActive(): void {
    void this.projectIo.copyToClipboard(
      this.options(),
      this.engine.selectedExportFrameId() ?? undefined,
    );
  }

  private options() {
    return {
      includePaper: this.includePaper(),
      applyBluePencil: this.applyBluePencil(),
    };
  }
}
