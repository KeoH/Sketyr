import { Component, DestroyRef, HostListener, OnDestroy, OnInit, inject, signal, viewChild } from '@angular/core';
import { PAPER_PRESETS, type PaperPreset } from './core/models';
import { ProjectIoService } from './core/project-io.service';
import { UnsavedGuardService } from './core/unsaved-guard.service';
import { WasmEngineService } from './core/wasm-engine.service';
import { WindowService } from './core/window.service';
import { BrushPanelComponent } from './features/brushes/brush-panel.component';
import { ExportPanelComponent } from './features/export/export-panel.component';
import { IdeationPanelComponent } from './features/ideation/ideation-panel.component';
import { LayersPanelComponent } from './features/layers/layers-panel.component';
import { UnsavedChangesModalComponent } from './features/modals/unsaved-changes-modal.component';
import { ViewportComponent, type CursorWorldInfo } from './features/viewport/viewport.component';
import { TitlebarComponent } from './shell/titlebar.component';

@Component({
  selector: 'app-root',
  imports: [
    TitlebarComponent,
    ViewportComponent,
    BrushPanelComponent,
    LayersPanelComponent,
    IdeationPanelComponent,
    ExportPanelComponent,
    UnsavedChangesModalComponent,
  ],
  template: `
    <div class="studio-shell" [class.zen]="zenMode()">
      @if (!zenMode()) {
        <app-titlebar
          [zenMode]="zenMode()"
          [showTileGrid]="showTileGrid()"
          [rightDockCollapsed]="rightDockCollapsed()"
          (toggleZen)="toggleZen()"
          (toggleTileGrid)="toggleTileGrid()"
          (toggleRightDock)="toggleRightDock()"
          (openProject)="onOpenProjectRequest()"
          (selectInspectorTab)="onSelectInspectorTab($event)"
        />
      }

      @if (projectIo.recoveryMeta(); as rec) {
        <div class="recovery-banner" role="alert">
          <span>
            Se encontró un auto-guardado de <strong>{{ rec.projectName }}</strong>.
          </span>
          <div class="recovery-actions">
            <button type="button" class="rec-btn primary" (click)="projectIo.recoverAutosave()">
              Recuperar
            </button>
            <button type="button" class="rec-btn" (click)="projectIo.dismissAutosave()">
              Descartar
            </button>
          </div>
        </div>
      }

      <div class="workspace">
        @if (!zenMode()) {
          <aside class="tool-rail" aria-label="Herramientas">
            <button
              type="button"
              class="tool-btn"
              [class.active]="engine.activeTool() === 'brush'"
              title="Pincel (B)"
              (click)="engine.setActiveTool('brush')"
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
                <path d="M12 19l7-7 3 3-7 7-3-3z" />
                <path d="M18 13l-1.5-7.5L2 2l3.5 14.5L13 18l5-5z" />
              </svg>
            </button>

            <button
              type="button"
              class="tool-btn"
              [class.active]="engine.activeTool() === 'eraser'"
              title="Goma de borrar (E)"
              (click)="engine.setActiveTool('eraser')"
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
                <path d="M20 20H7L3 16c-.8-.8-.8-2 0-2.8l9.8-9.8c.8-.8 2-.8 2.8 0l5 5c.8.8.8 2 0 2.8L12 20" />
              </svg>
            </button>

            <button
              type="button"
              class="tool-btn"
              [class.active]="engine.activeTool() === 'pan'"
              title="Navegar / Mover lienzo (H o Espacio)"
              (click)="engine.setActiveTool('pan')"
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
                <path d="M12 2v20M2 12h20M12 2l-3 3M12 2l3 3M12 22l-3-3M12 22l3-3M2 12l3-3M2 12l3 3M22 12l-3-3M22 12l-3 3" />
              </svg>
            </button>

            <span class="rail-sep"></span>

            <button
              type="button"
              class="tool-btn"
              [class.active]="engine.symmetry().enabled"
              title="Simetría libre (S · Shift+S para 2 puntos)"
              (click)="onSymmetryToolClick($event)"
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
                <line x1="12" y1="3" x2="12" y2="21" stroke-dasharray="3 3" />
                <polygon points="9,7 4,12 9,17" />
                <polygon points="15,7 20,12 15,17" opacity="0.55" />
              </svg>
            </button>
            <button
              type="button"
              class="tool-btn"
              [class.active]="engine.activeTool() === 'lasso_fill'"
              title="Lasso Fill / Masa (L · Alt resta)"
              (click)="engine.setActiveTool('lasso_fill')"
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
                <path d="M7 18c-3-1-4-5-2-9s6-5 10-4 5 5 3 9-7 5-11 4z" />
              </svg>
            </button>
            <button
              type="button"
              class="tool-btn"
              [class.active]="engine.activeTool() === 'transform'"
              title="Transformación rápida (T)"
              (click)="engine.setActiveTool('transform')"
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
                <rect x="4" y="4" width="16" height="16" rx="2" stroke-dasharray="4 2" />
                <circle cx="4" cy="4" r="1.5" fill="currentColor" />
                <circle cx="20" cy="4" r="1.5" fill="currentColor" />
                <circle cx="4" cy="20" r="1.5" fill="currentColor" />
                <circle cx="20" cy="20" r="1.5" fill="currentColor" />
              </svg>
            </button>

            <div class="rail-spacer"></div>

            <button
              type="button"
              class="color-indicator"
              [style.background-color]="engine.brushColor()"
              [title]="'Color activo: ' + engine.brushColor()"
              (click)="inspectorTab.set('brushes')"
            ></button>
          </aside>
        }

        <main class="canvas-area">
          <app-viewport
            [showTileGrid]="showTileGrid()"
            (cursorMoved)="cursor.set($event)"
          />

          @if (zenMode()) {
            <button type="button" class="zen-pill" (click)="toggleZen()">
              Salir de Zen <kbd>Tab</kbd>
            </button>
          }
        </main>

        @if (!zenMode() && !rightDockCollapsed()) {
          <aside class="inspector" aria-label="Propiedades">
            <div class="inspector-tabs five" role="tablist">
              <button
                type="button"
                role="tab"
                class="tab-btn"
                [attr.aria-selected]="inspectorTab() === 'brushes'"
                [class.active]="inspectorTab() === 'brushes'"
                (click)="inspectorTab.set('brushes')"
              >
                Pincel
              </button>
              <button
                type="button"
                role="tab"
                class="tab-btn"
                [attr.aria-selected]="inspectorTab() === 'layers'"
                [class.active]="inspectorTab() === 'layers'"
                (click)="inspectorTab.set('layers')"
              >
                Capas
              </button>
              <button
                type="button"
                role="tab"
                class="tab-btn"
                [attr.aria-selected]="inspectorTab() === 'ideation'"
                [class.active]="inspectorTab() === 'ideation'"
                (click)="inspectorTab.set('ideation')"
              >
                Guías
              </button>
              <button
                type="button"
                role="tab"
                class="tab-btn"
                [attr.aria-selected]="inspectorTab() === 'export'"
                [class.active]="inspectorTab() === 'export'"
                (click)="inspectorTab.set('export')"
              >
                Export
              </button>
              <button
                type="button"
                role="tab"
                class="tab-btn"
                [attr.aria-selected]="inspectorTab() === 'canvas'"
                [class.active]="inspectorTab() === 'canvas'"
                (click)="inspectorTab.set('canvas')"
              >
                Lienzo
              </button>
            </div>

            @if (inspectorTab() === 'brushes') {
              <app-brush-panel />
            } @else if (inspectorTab() === 'layers') {
              <app-layers-panel />
            } @else if (inspectorTab() === 'ideation') {
              <app-ideation-panel />
            } @else if (inspectorTab() === 'export') {
              <app-export-panel />
            } @else {
              <section class="panel-section">
                <div class="section-title">Papel y fondo</div>
                <div class="preset-grid">
                  @for (preset of paperPresets; track preset.id) {
                    <button
                      type="button"
                      class="preset-chip"
                      [class.active]="engine.paper().color === preset.hex"
                      (click)="selectPaper(preset)"
                    >
                      <span class="chip-dot" [style.background-color]="preset.hex"></span>
                      <span>{{ preset.label }}</span>
                    </button>
                  }
                </div>

                <label class="toggle-row">
                  <span>Grano procedural</span>
                  <input
                    type="checkbox"
                    [checked]="engine.paper().grainEnabled"
                    (change)="onGrainToggle($event)"
                  />
                </label>

                <label class="slider-row">
                  <span class="slider-header">
                    <span>Intensidad de grano</span>
                    <span class="mono">{{ grainPercent() }}%</span>
                  </span>
                  <input
                    type="range"
                    min="0"
                    max="100"
                    [value]="grainPercent()"
                    [disabled]="!engine.paper().grainEnabled"
                    (input)="onGrainInput($event)"
                  />
                </label>
              </section>

              <section class="panel-section">
                <div class="section-title">Rejilla y tiles</div>

                <label class="toggle-row">
                  <span>Rejilla adaptativa <kbd>G</kbd></span>
                  <input
                    type="checkbox"
                    [checked]="engine.paper().gridEnabled"
                    (change)="onGridToggle($event)"
                  />
                </label>

                <label class="slider-row">
                  <span class="slider-header">
                    <span>Espaciado base</span>
                    <span class="mono">{{ engine.paper().gridSpacing }} px</span>
                  </span>
                  <input
                    type="range"
                    min="16"
                    max="256"
                    step="16"
                    [value]="engine.paper().gridSpacing"
                    [disabled]="!engine.paper().gridEnabled"
                    (input)="onGridSpacingInput($event)"
                  />
                </label>

                <label class="toggle-row">
                  <span>Límites tile 512×512</span>
                  <input
                    type="checkbox"
                    [checked]="showTileGrid()"
                    (change)="onTileGridToggle($event)"
                  />
                </label>
              </section>

              <section class="panel-section">
                <div class="section-title">Cámara</div>
                <div class="btn-row">
                  <button type="button" class="panel-btn" (click)="engine.toggleFlipX()">
                    Voltear H <kbd>F</kbd>
                  </button>
                  <button type="button" class="panel-btn" (click)="engine.resetRotation()">
                    0° Rot
                  </button>
                </div>
                <button type="button" class="panel-btn full" (click)="engine.resetView()">
                  Restablecer vista <kbd>0</kbd>
                </button>
              </section>

              <section class="panel-section">
                <div class="section-title">Motor Rust / WASM</div>
                <dl class="diag-list">
                  <dt>Estado</dt>
                  <dd [class.ok]="engine.ready()" [class.err]="!!engine.error()">
                    {{ engine.ready() ? 'Activo' : engine.error() ? 'Error' : 'Cargando…' }}
                  </dd>
                  <dt>Esquema</dt>
                  <dd class="mono">v{{ engine.stats().schemaVersion }}</dd>
                  <dt>Tamaño de tile</dt>
                  <dd class="mono">{{ engine.stats().tileSize }} px</dd>
                  <dt>Tiles en RAM</dt>
                  <dd class="mono">{{ engine.stats().totalTileCount }}</dd>
                  <dt>Historial Undo</dt>
                  <dd class="mono">{{ formatBytes(engine.history().memoryBytes) }}</dd>
                  <dt>Rango visible</dt>
                  <dd class="mono">
                    [{{ engine.tileRange().minTx }}..{{ engine.tileRange().maxTx }}] ×
                    [{{ engine.tileRange().minTy }}..{{ engine.tileRange().maxTy }}]
                  </dd>
                </dl>
              </section>

              <section class="panel-section hints">
                <div class="section-title">Controles</div>
                <ul class="hint-list">
                  <li><kbd>B</kbd> Pincel · <kbd>E</kbd> Goma · <kbd>H</kbd> Mano</li>
                  <li><kbd>L</kbd> Lasso Fill (<kbd>Alt</kbd> resta) · <kbd>T</kbd> Transformar</li>
                  <li><kbd>S</kbd> Simetría · <kbd>Shift+S</kbd> Eje 2 puntos</li>
                  <li><kbd>V</kbd> Test de silueta</li>
                  <li><kbd>[</kbd> / <kbd>]</kbd> Tamaño de pincel</li>
                  <li><kbd>Ctrl+Z</kbd> / <kbd>Ctrl+Shift+Z</kbd> Deshacer/Rehacer</li>
                  <li><kbd>R</kbd> + arrastrar Rotar (<kbd>Shift</kbd> 15°)</li>
                  <li><kbd>F</kbd> Voltear · <kbd>G</kbd> Rejilla · <kbd>0</kbd> Reset</li>
                </ul>
              </section>
            }
          </aside>
        }
      </div>

      @if (!zenMode()) {
        <footer class="statusbar">
          <div class="status-group">
            <span>
              <strong>{{ toolLabel() }}</strong>
              @if (engine.activePreset(); as p) {
                <span class="muted"> · {{ p.name }} ({{ p.stroke.sizePx.toFixed(1) }}px)</span>
              }
            </span>
            <span>Zoom <strong class="mono">{{ engine.zoomPercent() }}%</strong></span>
            <span>Rot <strong class="mono">{{ engine.rotationDeg() }}°</strong></span>
            <span>Flip <strong>{{ engine.camera().flipX ? 'H' : 'Off' }}</strong></span>
            @if (engine.symmetry().enabled) {
              <span class="status-accent">
                Simetría: {{ symmetrySummary() }}
              </span>
            }
            @if (engine.silhouetteTest()) {
              <span class="status-warm">Silueta</span>
            }
          </div>
          <div class="status-group">
            @if (engine.activeLayer(); as lyr) {
              <span>
                Capa <strong>{{ lyr.name }}</strong>
                @if (lyr.bluePencilTint.enabled) {
                  <span class="status-accent"> [BP]</span>
                }
              </span>
            }
            <span class="mono">
              Undo {{ engine.history().undoCount }} / Redo {{ engine.history().redoCount }}
            </span>
            <span class="mono">
              Mundo ({{ cursor().worldX.toFixed(0) }}, {{ cursor().worldY.toFixed(0) }})
            </span>
            <span>
              Tiles RAM <strong class="mono">{{ engine.stats().totalTileCount }}</strong>
            </span>
          </div>
        </footer>
      }

      <app-unsaved-changes-modal />
    </div>
  `,
  styles: `
    .studio-shell {
      display: flex;
      flex-direction: column;
      width: 100vw;
      height: 100vh;
      background: var(--bg-app);
      overflow: hidden;
    }

    .workspace {
      display: flex;
      flex: 1;
      min-height: 0;
      overflow: hidden;
    }

    .tool-rail {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 6px;
      width: 44px;
      padding: 8px 0;
      background: var(--bg-panel);
      border-right: 1px solid var(--border-subtle);
      flex-shrink: 0;
    }

    .tool-btn {
      width: 30px;
      height: 30px;
      display: grid;
      place-items: center;
      border-radius: var(--radius-md);
      border: 1px solid transparent;
      background: transparent;
      color: var(--text-secondary);
      transition: background 120ms ease, color 120ms ease, border-color 120ms ease;
    }

    .tool-btn svg {
      width: 16px;
      height: 16px;
    }

    .tool-btn:hover:not(:disabled) {
      background: var(--bg-surface);
      color: var(--text-primary);
    }

    .tool-btn.active {
      background: var(--accent-dim);
      color: var(--accent);
      border-color: var(--accent-border);
    }

    .rail-sep {
      width: 22px;
      height: 1px;
      background: var(--border-subtle);
      margin: 2px 0;
    }

    .rail-spacer {
      flex: 1;
    }

    .color-indicator {
      width: 24px;
      height: 24px;
      border-radius: 6px;
      border: 1.5px solid rgba(255, 255, 255, 0.35);
      box-shadow: 0 0 0 1px rgba(13, 16, 23, 0.7);
      padding: 0;
    }

    .canvas-area {
      position: relative;
      display: flex;
      flex: 1;
      min-width: 0;
      min-height: 0;
    }

    .zen-pill {
      position: absolute;
      top: 12px;
      right: 12px;
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 5px 10px;
      border-radius: 999px;
      border: 1px solid var(--border-strong);
      background: rgba(19, 23, 34, 0.85);
      backdrop-filter: blur(8px);
      color: var(--text-secondary);
      font-size: 11px;
    }

    .zen-pill:hover {
      color: var(--text-primary);
      border-color: var(--accent-border);
    }

    .inspector {
      width: 268px;
      padding: 10px;
      background: var(--bg-panel);
      border-left: 1px solid var(--border-subtle);
      overflow-y: auto;
      display: flex;
      flex-direction: column;
      gap: 10px;
      flex-shrink: 0;
    }

    .inspector-tabs {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 4px;
      padding: 3px;
      border-radius: var(--radius-md);
      background: var(--bg-app);
      border: 1px solid var(--border-subtle);
    }

    .inspector-tabs.three {
      grid-template-columns: repeat(3, 1fr);
    }

    .inspector-tabs.four {
      grid-template-columns: repeat(4, 1fr);
    }

    .recovery-banner {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 6px 12px;
      background: var(--warm-dim);
      border-bottom: 1px solid var(--warm-border);
      color: #fde68a;
      font-size: 11.5px;
      flex-shrink: 0;
    }

    .recovery-actions {
      display: flex;
      gap: 6px;
    }

    .rec-btn {
      height: 23px;
      padding: 0 9px;
      border-radius: var(--radius-sm);
      border: 1px solid var(--border-strong);
      background: var(--bg-panel);
      color: var(--text-primary);
      font-size: 11px;
    }

    .rec-btn.primary {
      background: var(--warm);
      border-color: var(--warm);
      color: #111318;
      font-weight: 600;
    }

    .inspector-tabs.four .tab-btn {
      font-size: 10.5px;
      padding: 0 2px;
    }

    .inspector-tabs.five {
      grid-template-columns: repeat(5, 1fr);
    }

    .inspector-tabs.five .tab-btn {
      font-size: 10px;
      padding: 0 1px;
    }

    .tab-btn {
      height: 24px;
      border: none;
      border-radius: var(--radius-sm);
      background: transparent;
      color: var(--text-secondary);
      font-size: 11px;
      font-weight: 500;
    }

    .tab-btn.active {
      background: var(--bg-surface);
      color: var(--text-primary);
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

    .preset-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 6px;
    }

    .preset-chip {
      display: flex;
      align-items: center;
      gap: 6px;
      padding: 5px 7px;
      border-radius: var(--radius-sm);
      border: 1px solid var(--border-subtle);
      background: var(--bg-input);
      color: var(--text-secondary);
      font-size: 11px;
    }

    .preset-chip:hover {
      border-color: var(--border-strong);
      color: var(--text-primary);
    }

    .preset-chip.active {
      border-color: var(--accent-border);
      background: var(--accent-dim);
      color: var(--text-primary);
    }

    .chip-dot {
      width: 11px;
      height: 11px;
      border-radius: 3px;
      border: 1px solid rgba(255, 255, 255, 0.18);
      flex-shrink: 0;
    }

    .toggle-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      font-size: 11.5px;
      color: var(--text-secondary);
      cursor: pointer;
    }

    .toggle-row input[type='checkbox'] {
      accent-color: var(--accent);
    }

    .slider-row {
      display: flex;
      flex-direction: column;
      gap: 4px;
      font-size: 11px;
      color: var(--text-secondary);
    }

    .slider-header {
      display: flex;
      justify-content: space-between;
    }

    .slider-row input[type='range'] {
      width: 100%;
      accent-color: var(--accent);
    }

    .btn-row {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 6px;
    }

    .panel-btn {
      height: 26px;
      padding: 0 8px;
      border-radius: var(--radius-sm);
      border: 1px solid var(--border-strong);
      background: var(--bg-input);
      color: var(--text-primary);
      font-size: 11px;
    }

    .panel-btn:hover {
      background: var(--bg-surface-hover);
      border-color: var(--accent-border);
    }

    .panel-btn.full {
      width: 100%;
    }

    .diag-list {
      margin: 0;
      display: grid;
      grid-template-columns: auto 1fr;
      gap: 4px 10px;
      font-size: 11px;
    }

    .diag-list dt {
      color: var(--text-muted);
    }

    .diag-list dd {
      margin: 0;
      text-align: right;
      color: var(--text-primary);
    }

    .diag-list dd.ok {
      color: var(--accent);
    }

    .diag-list dd.err {
      color: var(--danger);
    }

    .hint-list {
      margin: 0;
      padding: 0;
      list-style: none;
      display: flex;
      flex-direction: column;
      gap: 4px;
      color: var(--text-secondary);
      font-size: 11px;
    }

    kbd {
      display: inline-block;
      padding: 0 4px;
      border-radius: 3px;
      background: var(--bg-app);
      border: 1px solid var(--border-strong);
      font-family: var(--font-mono);
      font-size: 9.5px;
      color: var(--text-primary);
    }

    .mono {
      font-family: var(--font-mono);
    }

    .muted {
      color: var(--text-muted);
    }

    .status-accent {
      color: var(--accent);
      font-weight: 500;
    }

    .status-warm {
      color: var(--warm-hover);
      font-weight: 500;
    }

    .statusbar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      height: 24px;
      padding: 0 12px;
      background: var(--bg-app);
      border-top: 1px solid var(--border-subtle);
      color: var(--text-secondary);
      font-size: 10.5px;
      flex-shrink: 0;
    }

    .status-group {
      display: flex;
      align-items: center;
      gap: 14px;
    }

    .status-group strong {
      color: var(--text-primary);
      font-weight: 500;
    }
  `,
})
export class AppComponent implements OnInit, OnDestroy {
  readonly engine = inject(WasmEngineService);
  readonly projectIo = inject(ProjectIoService);
  private readonly windowService = inject(WindowService);
  private readonly unsavedGuard = inject(UnsavedGuardService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly unsavedModal = viewChild.required(UnsavedChangesModalComponent);
  private handlingCloseRequest = false;

  readonly paperPresets = PAPER_PRESETS;
  readonly zenMode = signal(false);
  readonly showTileGrid = signal(false);
  readonly rightDockCollapsed = signal(false);
  readonly inspectorTab = signal<'brushes' | 'layers' | 'ideation' | 'export' | 'canvas'>(
    'brushes',
  );
  readonly cursor = signal<CursorWorldInfo>({ worldX: 0, worldY: 0, tileX: 0, tileY: 0 });

  private readonly onKeyDown = (event: KeyboardEvent): void => {
    if (document.querySelector('dialog[open]')) {
      return;
    }
    const mod = event.ctrlKey || event.metaKey;
    if (mod) {
      const k = event.key.toLowerCase();
      if (k === 's') {
        event.preventDefault();
        void this.projectIo.saveProject(event.shiftKey);
        return;
      }
      if (k === 'o') {
        event.preventDefault();
        this.onOpenProjectRequest();
        return;
      }
      if (k === 'n') {
        event.preventDefault();
        void this.projectIo.newProject();
        return;
      }
      if (k === 'e' && event.shiftKey) {
        event.preventDefault();
        this.zenMode.set(false);
        this.inspectorTab.set('export');
        return;
      }
    }
    if (event.key === 'Tab') {
      event.preventDefault();
      this.toggleZen();
    }
  };

  ngOnInit(): void {
    this.unsavedGuard.register((req) => this.unsavedModal().confirm(req));
    this.destroyRef.onDestroy(() => {
      this.unsavedGuard.unregister();
      this.projectIo.stopAutosave();
    });
    void this.windowService.init();
    void this.bootstrapSession();
    void this.registerTauriCloseGuard();
    window.addEventListener('keydown', this.onKeyDown);
  }

  private async bootstrapSession(): Promise<void> {
    await this.engine.init();
    const opened = await this.projectIo.openStartupFileIfPresent();
    await this.projectIo.initAutosave(!opened);
  }

  onOpenProjectRequest(): void {
    if (this.windowService.isTauri) {
      void this.projectIo.openProject();
    } else {
      this.zenMode.set(false);
      this.inspectorTab.set('export');
    }
  }

  ngOnDestroy(): void {
    window.removeEventListener('keydown', this.onKeyDown);
  }

  @HostListener('window:beforeunload', ['$event'])
  onBeforeUnload(event: BeforeUnloadEvent): void {
    if (this.engine.dirty()) {
      event.preventDefault();
      event.returnValue = '';
    }
  }

  private async registerTauriCloseGuard(): Promise<void> {
    if (!this.windowService.isTauri) return;
    try {
      const { getCurrentWindow } = await import('@tauri-apps/api/window');
      const win = getCurrentWindow();
      const unlisten = await win.onCloseRequested(async (event) => {
        if (!this.engine.dirty()) {
          return;
        }
        event.preventDefault();
        if (this.handlingCloseRequest) return;
        this.handlingCloseRequest = true;
        try {
          const choice = await this.unsavedModal().confirm({
            projectName: this.engine.documentName(),
            actionLabel: 'cerrar la aplicación',
            allowSave: true,
          });
          if (choice === 'save') {
            const saved = await this.projectIo.saveProject(false);
            if (saved) {
              await win.destroy();
            }
          } else if (choice === 'discard') {
            await this.projectIo.clearAutosave();
            await win.destroy();
          }
        } finally {
          this.handlingCloseRequest = false;
        }
      });
      this.destroyRef.onDestroy(() => unlisten());
    } catch {
      // Ignore outside Tauri runtime
    }
  }

  toolLabel(): string {
    const tool = this.engine.activeTool();
    if (tool === 'eraser') return 'Goma';
    if (tool === 'lasso_fill') return 'Lasso Fill';
    if (tool === 'transform') return 'Transformar';
    if (tool === 'pan') return 'Mano';
    return 'Pincel';
  }

  symmetrySummary(): string {
    const sym = this.engine.symmetry();
    if (sym.mode === 'radial') {
      return `Radial ${sym.radialSegments}×${sym.kaleidoscope ? ' K' : ''}`;
    }
    const deg = Math.round((sym.angleRad * 180) / Math.PI);
    return `Lineal ${deg}°`;
  }

  onSymmetryToolClick(event: MouseEvent): void {
    if (event.shiftKey) {
      this.engine.startPlacingSymmetryAxis();
    } else {
      this.engine.toggleSymmetry();
    }
  }

  grainPercent(): number {
    return Math.round(this.engine.paper().grainIntensity * 100);
  }

  formatBytes(bytes: number): string {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }

  toggleZen(): void {
    this.zenMode.update((v) => !v);
  }

  toggleTileGrid(): void {
    this.showTileGrid.update((v) => !v);
  }

  toggleRightDock(): void {
    this.rightDockCollapsed.update((v) => !v);
  }

  onSelectInspectorTab(tab: 'brushes' | 'layers' | 'ideation' | 'export' | 'canvas'): void {
    this.zenMode.set(false);
    this.rightDockCollapsed.set(false);
    this.inspectorTab.set(tab);
  }

  selectPaper(preset: PaperPreset): void {
    this.engine.setPaperPreset(preset);
  }

  onGrainToggle(event: Event): void {
    const checked = (event.target as HTMLInputElement).checked;
    this.engine.setGrainEnabled(checked);
  }

  onGrainInput(event: Event): void {
    const value = Number((event.target as HTMLInputElement).value);
    this.engine.setGrainIntensity(value / 100);
  }

  onGridToggle(event: Event): void {
    const checked = (event.target as HTMLInputElement).checked;
    this.engine.setGridEnabled(checked);
  }

  onGridSpacingInput(event: Event): void {
    const value = Number((event.target as HTMLInputElement).value);
    this.engine.setGridSpacing(value);
  }

  onTileGridToggle(event: Event): void {
    const checked = (event.target as HTMLInputElement).checked;
    this.showTileGrid.set(checked);
  }
}
