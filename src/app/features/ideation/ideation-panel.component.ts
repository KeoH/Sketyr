import { Component, computed, inject } from '@angular/core';
import type { HeadRuler } from '../../core/models';
import { WasmEngineService } from '../../core/wasm-engine.service';
import { IconComponent } from '../../shared/icon.component';

@Component({
  selector: 'app-ideation-panel',
  imports: [IconComponent],
  template: `
    <div class="ideation-panel">
      <section class="panel-section">
        <div class="section-header">
          <span class="section-title">Simetría</span>
          <button
            type="button"
            class="pill-toggle"
            [class.active]="engine.symmetry().enabled"
            (click)="engine.toggleSymmetry()"
          >
            {{ engine.symmetry().enabled ? 'ON' : 'OFF' }}
          </button>
        </div>

        <div class="mode-switch" role="group" aria-label="Modo de simetría">
          <button
            type="button"
            class="mode-btn"
            [class.active]="engine.symmetry().mode === 'linear'"
            (click)="engine.setSymmetryMode('linear')"
          >
            Lineal
          </button>
          <button
            type="button"
            class="mode-btn"
            [class.active]="engine.symmetry().mode === 'radial'"
            (click)="engine.setSymmetryMode('radial')"
          >
            Radial
          </button>
        </div>

        @if (engine.symmetry().mode === 'radial') {
          <div class="slider-row">
            <label for="radial-segments" class="slider-header">
              <span>Segmentos</span>
              <span class="mono">{{ engine.symmetry().radialSegments }}×</span>
            </label>
            <input
              id="radial-segments"
              type="range"
              min="2"
              max="16"
              step="1"
              [value]="engine.symmetry().radialSegments"
              (input)="onRadialSegmentsInput($event)"
            />
          </div>

          <label class="toggle-row">
            <span>Kaleidoscopio (2× espejo)</span>
            <input
              type="checkbox"
              [checked]="engine.symmetry().kaleidoscope"
              (change)="onKaleidoscopeToggle($event)"
            />
          </label>
        }

        <div class="slider-row">
          <label for="symmetry-angle" class="slider-header">
            <span>Ángulo del eje</span>
            <span class="mono">{{ symAngleDeg() }}°</span>
          </label>
          <input
            id="symmetry-angle"
            type="range"
            min="-180"
            max="180"
            step="1"
            [value]="symAngleDeg()"
            (input)="onAngleInput($event)"
          />
        </div>

        <div class="btn-row three">
          <button type="button" class="panel-btn" (click)="setAngleDeg(0)">0°</button>
          <button type="button" class="panel-btn" (click)="setAngleDeg(45)">45°</button>
          <button type="button" class="panel-btn" (click)="setAngleDeg(90)">90°</button>
        </div>

        <div class="btn-row">
          <button
            type="button"
            class="panel-btn"
            [class.active]="engine.placingSymmetryAxis()"
            (click)="toggleTwoPoint()"
          >
            {{ engine.placingSymmetryAxis() ? 'Cancelar eje' : '2 puntos' }}
          </button>
          <button type="button" class="panel-btn" (click)="engine.centerSymmetryInView()">
            Centrar
          </button>
        </div>
      </section>

      <section class="panel-section">
        <div class="section-header">
          <span class="section-title">Test de silueta</span>
          <span class="mono badge" [class.active]="engine.silhouetteTest()">
            {{ engine.silhouetteTest() ? 'ON' : 'OFF' }}
          </span>
        </div>
        <button
          type="button"
          class="panel-btn full"
          [class.active]="engine.silhouetteTest()"
          (click)="engine.toggleSilhouetteTest()"
        >
          {{ engine.silhouetteTest() ? 'Salir de test de silueta' : 'Ver silueta sólida' }}
          <kbd>V</kbd>
        </button>
      </section>

      <section class="panel-section">
        <div class="section-header">
          <span class="section-title">Guías y proporciones</span>
          <label class="inline-check">
            <input
              type="checkbox"
              [checked]="engine.guides().visible"
              (change)="onGuidesVisibleToggle($event)"
            />
            <span>Ver</span>
          </label>
        </div>

        <div class="sub-label">Regla de cabezas (Turnaround)</div>
        <div class="btn-row four">
          @for (h of headPresets; track h) {
            <button type="button" class="panel-btn" (click)="engine.addHeadRulerPreset(h)">
              {{ h }}c
            </button>
          }
        </div>

        @if (engine.guides().headRulers.length > 0) {
          <div class="guide-list">
            @for (ruler of engine.guides().headRulers; track ruler.id) {
              <div class="guide-item">
                <span class="guide-label">{{ ruler.label }}</span>
                <input
                  type="number"
                  class="mini-num"
                  min="2"
                  max="12"
                  aria-label="Número de cabezas"
                  [value]="ruler.heads"
                  (change)="onRulerHeadsChange(ruler, $event)"
                />
                <button
                  type="button"
                  class="del-btn"
                  title="Eliminar regla"
                  aria-label="Eliminar regla"
                  (click)="engine.removeHeadRuler(ruler.id)"
                >
                  <app-icon name="trash" [size]="12" />
                </button>
              </div>
            }
          </div>
        }

        <div class="sub-label">Líneas horizontales</div>
        <div class="btn-row">
          <button type="button" class="panel-btn" (click)="engine.addHorizontalGuide()">
            + Línea
          </button>
          <button type="button" class="panel-btn" (click)="engine.addBodyProportionPreset()">
            + Canon 7c
          </button>
        </div>

        @if (engine.guides().horizontalLines.length > 0) {
          <div class="guide-list">
            @for (g of engine.guides().horizontalLines; track g.id) {
              <div class="guide-item">
                <span class="guide-label">{{ g.label }}</span>
                <span class="mono guide-coord">{{ g.y.toFixed(0) }}</span>
                <button
                  type="button"
                  class="del-btn"
                  title="Eliminar guía"
                  aria-label="Eliminar guía"
                  (click)="engine.removeHorizontalGuide(g.id)"
                >
                  <app-icon name="trash" [size]="12" />
                </button>
              </div>
            }
          </div>

          <button type="button" class="panel-btn full subtle" (click)="engine.clearGuides()">
            Limpiar todas las guías
          </button>
        }
      </section>
    </div>
  `,
  styles: `
    .ideation-panel {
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

    .section-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
    }

    .section-title {
      font-size: 10.5px;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      color: var(--text-muted);
    }

    .pill-toggle,
    .badge {
      padding: 2px 8px;
      border-radius: 999px;
      border: 1px solid var(--border-strong);
      background: var(--bg-input);
      color: var(--text-secondary);
      font-size: 10px;
      font-weight: 600;
    }

    .pill-toggle.active,
    .badge.active {
      background: var(--accent-dim);
      border-color: var(--accent-border);
      color: var(--accent);
    }

    .mode-switch {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 4px;
      padding: 2px;
      border-radius: var(--radius-sm);
      background: var(--bg-input);
      border: 1px solid var(--border-subtle);
    }

    .mode-btn {
      height: 23px;
      border: none;
      border-radius: 3px;
      background: transparent;
      color: var(--text-secondary);
      font-size: 11px;
    }

    .mode-btn.active {
      background: var(--bg-surface-active);
      color: var(--text-primary);
    }

    .slider-row {
      display: flex;
      flex-direction: column;
      gap: 2px;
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
      margin: 0;
    }

    .toggle-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      font-size: 11px;
      color: var(--text-secondary);
      cursor: pointer;
    }

    .toggle-row input[type='checkbox'],
    .inline-check input[type='checkbox'] {
      accent-color: var(--accent);
    }

    .inline-check {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      font-size: 10.5px;
      color: var(--text-secondary);
      cursor: pointer;
    }

    .btn-row {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 5px;
    }

    .btn-row.three {
      grid-template-columns: repeat(3, 1fr);
    }

    .btn-row.four {
      grid-template-columns: repeat(4, 1fr);
    }

    .panel-btn {
      height: 25px;
      padding: 0 7px;
      border-radius: var(--radius-sm);
      border: 1px solid var(--border-strong);
      background: var(--bg-input);
      color: var(--text-primary);
      font-size: 11px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 5px;
    }

    .panel-btn:hover {
      background: var(--bg-surface-hover);
      border-color: var(--accent-border);
    }

    .panel-btn.active {
      background: var(--accent-dim);
      border-color: var(--accent-border);
      color: var(--accent);
    }

    .panel-btn.full {
      width: 100%;
    }

    .panel-btn.subtle {
      color: var(--text-secondary);
    }

    .sub-label {
      font-size: 10px;
      color: var(--text-muted);
      margin-top: 2px;
    }

    .guide-list {
      display: flex;
      flex-direction: column;
      gap: 3px;
      max-height: 140px;
      overflow-y: auto;
    }

    .guide-item {
      display: grid;
      grid-template-columns: 1fr auto auto;
      align-items: center;
      gap: 6px;
      padding: 3px 6px;
      border-radius: var(--radius-sm);
      background: var(--bg-input);
      border: 1px solid var(--border-subtle);
      font-size: 10.5px;
    }

    .guide-label {
      color: var(--text-primary);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .guide-coord {
      color: var(--text-muted);
      font-size: 10px;
    }

    .mini-num {
      width: 42px;
      height: 20px;
      padding: 0 4px;
      border-radius: 3px;
      border: 1px solid var(--border-strong);
      background: var(--bg-panel);
      color: var(--text-primary);
      font-family: var(--font-mono);
      font-size: 10px;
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
  `,
})
export class IdeationPanelComponent {
  readonly engine = inject(WasmEngineService);
  readonly headPresets = [5, 6, 7, 8];

  readonly symAngleDeg = computed(() =>
    Math.round((this.engine.symmetry().angleRad * 180) / Math.PI),
  );

  onRadialSegmentsInput(event: Event): void {
    const val = Number((event.target as HTMLInputElement).value);
    this.engine.setSymmetryRadialSegments(val);
  }

  onKaleidoscopeToggle(event: Event): void {
    const checked = (event.target as HTMLInputElement).checked;
    this.engine.setSymmetryKaleidoscope(checked);
  }

  onAngleInput(event: Event): void {
    const deg = Number((event.target as HTMLInputElement).value);
    this.engine.setSymmetryAngle((deg * Math.PI) / 180);
  }

  setAngleDeg(deg: number): void {
    this.engine.setSymmetryAngle((deg * Math.PI) / 180);
    if (!this.engine.symmetry().enabled) {
      this.engine.setSymmetryEnabled(true);
    }
  }

  toggleTwoPoint(): void {
    if (this.engine.placingSymmetryAxis()) {
      this.engine.cancelPlacingSymmetryAxis();
    } else {
      this.engine.startPlacingSymmetryAxis();
    }
  }

  onGuidesVisibleToggle(event: Event): void {
    const checked = (event.target as HTMLInputElement).checked;
    this.engine.setGuidesVisible(checked);
  }

  onRulerHeadsChange(ruler: HeadRuler, event: Event): void {
    const heads = Number((event.target as HTMLInputElement).value);
    this.engine.updateHeadRuler(ruler.id, ruler.x, ruler.topY, ruler.bottomY, heads);
  }
}
