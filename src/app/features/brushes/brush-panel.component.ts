import { Component, ElementRef, computed, inject, signal, viewChild } from '@angular/core';
import {
  GRAIN_OPTIONS,
  INK_SWATCHES,
  type BrushCategory,
  type BrushPreset,
} from '../../core/models';
import { WasmEngineService } from '../../core/wasm-engine.service';
import { IconComponent } from '../../shared/icon.component';

const CATEGORY_LABELS: Record<BrushCategory, string> = {
  sketch: 'Boceto',
  ink: 'Tinta',
  mass: 'Masa',
  airbrush: 'Aeróg.',
  eraser: 'Goma',
};

@Component({
  selector: 'app-brush-panel',
  imports: [IconComponent],
  template: `
    <div class="brush-panel">
      <section class="panel-section">
        <div class="section-title">Color de trazo</div>
        <div class="color-row">
          <input
            id="ink-color-input"
            type="color"
            class="color-picker"
            aria-label="Selector de color de trazo"
            [value]="engine.brushColor()"
            (input)="onColorInput($event)"
          />
          <span class="mono color-hex">{{ engine.brushColor() }}</span>
        </div>
        <div class="swatch-row" role="group" aria-label="Colores rápidos">
          @for (swatch of inkSwatches; track swatch.id) {
            <button
              type="button"
              class="ink-swatch"
              [class.active]="engine.brushColor().toLowerCase() === swatch.hex.toLowerCase()"
              [style.background-color]="swatch.hex"
              [title]="swatch.label"
              (click)="engine.setBrushColorHex(swatch.hex)"
            ></button>
          }
        </div>
      </section>

      <section class="panel-section">
        <div class="section-header">
          <span class="section-title">Pinceles ({{ engine.presets().length }})</span>
          <button type="button" class="mini-link" title="Restaurar presets de fábrica" (click)="engine.resetBuiltinPresets()">
            Restaurar
          </button>
        </div>

        <div class="preset-list" role="listbox" aria-label="Lista de presets de pincel">
          @for (preset of engine.presets(); track preset.id) {
            <button
              type="button"
              role="option"
              class="preset-item"
              [attr.aria-selected]="engine.activePreset()?.id === preset.id"
              [class.active]="engine.activePreset()?.id === preset.id"
              (click)="engine.selectPreset(preset.id)"
            >
              <span
                class="preset-kind"
                [class.eraser]="preset.tool === 'eraser'"
                [title]="preset.tool === 'eraser' ? 'Goma de borrar' : 'Pincel'"
              >
                <app-icon [name]="preset.tool === 'eraser' ? 'eraser' : 'brush'" [size]="11" />
              </span>
              <span class="preset-name">{{ preset.name }}</span>
              <span class="preset-cat">{{ categoryLabel(preset.category) }}</span>
            </button>
          }
        </div>

        <div class="preset-actions">
          <button
            type="button"
            class="action-btn"
            title="Nuevo pincel"
            aria-label="Nuevo pincel"
            (click)="engine.createNewPreset()"
          >
            <app-icon name="plus" [size]="14" />
          </button>
          <button
            type="button"
            class="action-btn"
            title="Duplicar pincel"
            aria-label="Duplicar pincel"
            (click)="engine.duplicateActivePreset()"
          >
            <app-icon name="duplicate" [size]="14" />
          </button>
          <button
            type="button"
            class="action-btn"
            title="Importar preset (.json)"
            aria-label="Importar preset (.json)"
            (click)="triggerImport()"
          >
            <app-icon name="import" [size]="14" />
          </button>
          <button
            type="button"
            class="action-btn"
            title="Exportar preset (.json)"
            aria-label="Exportar preset (.json)"
            (click)="exportActive()"
          >
            <app-icon name="export" [size]="14" />
          </button>
          <button
            type="button"
            class="action-btn danger"
            title="Eliminar pincel personalizado"
            aria-label="Eliminar pincel personalizado"
            [disabled]="!canDeleteActive()"
            (click)="deleteActive()"
          >
            <app-icon name="trash" [size]="14" />
          </button>
        </div>
        <input
          #importInput
          type="file"
          accept=".json,application/json"
          class="hidden-file"
          (change)="onImportFile($event)"
        />

        @if (statusMessage()) {
          <div class="status-msg" [class.error]="statusError()">{{ statusMessage() }}</div>
        }
      </section>

      @if (engine.activePreset(); as p) {
        <section class="panel-section">
          <div class="editor-head">
            <div class="tip-preview" aria-hidden="true">
              <svg viewBox="0 0 48 48">
                <defs>
                  <radialGradient id="sketyrTipGrad" cx="50%" cy="50%" r="50%">
                    <stop offset="0%" stop-color="#e6edf3" stop-opacity="1" />
                    <stop [attr.offset]="hardnessStop()" stop-color="#e6edf3" stop-opacity="0.95" />
                    <stop offset="100%" stop-color="#e6edf3" stop-opacity="0" />
                  </radialGradient>
                </defs>
                <g [attr.transform]="tipTransform()">
                  <ellipse cx="24" cy="24" [attr.rx]="16" [attr.ry]="tipRadiusY()" fill="url(#sketyrTipGrad)" />
                </g>
              </svg>
            </div>
            <div class="name-wrap">
              <label for="preset-name-input" class="field-label">Nombre</label>
              <input
                id="preset-name-input"
                type="text"
                class="text-input"
                [value]="p.name"
                (change)="onNameChange($event)"
              />
            </div>
          </div>

          <details class="param-group" open>
            <summary>Trazo</summary>
            <div class="group-body">
              <div class="slider-row">
                <label for="brush-size" class="slider-header">
                  <span>Tamaño</span>
                  <span class="mono">{{ p.stroke.sizePx.toFixed(1) }} px</span>
                </label>
                <input
                  id="brush-size"
                  type="range"
                  [min]="p.stroke.minSizePx"
                  [max]="p.stroke.maxSizePx"
                  step="0.5"
                  [value]="p.stroke.sizePx"
                  [attr.aria-valuetext]="p.stroke.sizePx.toFixed(1) + ' píxeles'"
                  (input)="updateStroke('sizePx', $event)"
                />
              </div>

              <div class="slider-row">
                <label for="brush-opacity" class="slider-header">
                  <span>Opacidad</span>
                  <span class="mono">{{ pct(p.stroke.opacity) }}%</span>
                </label>
                <input
                  id="brush-opacity"
                  type="range"
                  min="1"
                  max="100"
                  [value]="pct(p.stroke.opacity)"
                  [attr.aria-valuetext]="pct(p.stroke.opacity) + ' por ciento'"
                  (input)="updateStrokePct('opacity', $event)"
                />
              </div>

              <div class="slider-row">
                <label for="brush-flow" class="slider-header">
                  <span>Flujo</span>
                  <span class="mono">{{ pct(p.stroke.flow) }}%</span>
                </label>
                <input
                  id="brush-flow"
                  type="range"
                  min="1"
                  max="100"
                  [value]="pct(p.stroke.flow)"
                  [attr.aria-valuetext]="pct(p.stroke.flow) + ' por ciento'"
                  (input)="updateStrokePct('flow', $event)"
                />
              </div>

              <div class="slider-row">
                <label for="brush-spacing" class="slider-header">
                  <span>Espaciado</span>
                  <span class="mono">{{ pct(p.stroke.spacing) }}%</span>
                </label>
                <input
                  id="brush-spacing"
                  type="range"
                  min="4"
                  max="150"
                  [value]="pct(p.stroke.spacing)"
                  (input)="updateStrokePct('spacing', $event)"
                />
              </div>

              <div class="slider-row">
                <label for="brush-stabilizer" class="slider-header">
                  <span>Estabilizador</span>
                  <span class="mono">{{ pct(p.stroke.stabilizer) }}%</span>
                </label>
                <input
                  id="brush-stabilizer"
                  type="range"
                  min="0"
                  max="100"
                  [value]="pct(p.stroke.stabilizer)"
                  (input)="updateStrokePct('stabilizer', $event)"
                />
              </div>

              <label class="toggle-row">
                <span>Acumular por trazo</span>
                <input
                  type="checkbox"
                  [checked]="p.stroke.accumulatePerStroke"
                  (change)="updateStrokeBool('accumulatePerStroke', $event)"
                />
              </label>
            </div>
          </details>

          <details class="param-group">
            <summary>Punta</summary>
            <div class="group-body">
              <div class="slider-row">
                <label for="tip-hardness" class="slider-header">
                  <span>Dureza</span>
                  <span class="mono">{{ pct(p.tip.hardness) }}%</span>
                </label>
                <input
                  id="tip-hardness"
                  type="range"
                  min="0"
                  max="100"
                  [value]="pct(p.tip.hardness)"
                  (input)="updateTipPct('hardness', $event)"
                />
              </div>

              <div class="slider-row">
                <label for="tip-roundness" class="slider-header">
                  <span>Redondez</span>
                  <span class="mono">{{ pct(p.tip.roundness) }}%</span>
                </label>
                <input
                  id="tip-roundness"
                  type="range"
                  min="5"
                  max="100"
                  [value]="pct(p.tip.roundness)"
                  (input)="updateTipPct('roundness', $event)"
                />
              </div>

              <div class="slider-row">
                <label for="tip-angle" class="slider-header">
                  <span>Ángulo</span>
                  <span class="mono">{{ angleDeg(p.tip.angleRad) }}°</span>
                </label>
                <input
                  id="tip-angle"
                  type="range"
                  min="-180"
                  max="180"
                  [value]="angleDeg(p.tip.angleRad)"
                  (input)="updateTipAngle($event)"
                />
              </div>

              <label class="toggle-row">
                <span>Seguir dirección del trazo</span>
                <input
                  type="checkbox"
                  [checked]="p.tip.followStrokeAngle"
                  (change)="updateTipBool('followStrokeAngle', $event)"
                />
              </label>
            </div>
          </details>

          <details class="param-group">
            <summary>Dispersión</summary>
            <div class="group-body">
              <div class="slider-row">
                <label for="scatter-pos" class="slider-header">
                  <span>Posición</span>
                  <span class="mono">{{ pct(p.scatter.positionJitter) }}%</span>
                </label>
                <input
                  id="scatter-pos"
                  type="range"
                  min="0"
                  max="100"
                  [value]="pct(p.scatter.positionJitter)"
                  (input)="updateScatterPct('positionJitter', $event)"
                />
              </div>

              <div class="slider-row">
                <label for="scatter-size" class="slider-header">
                  <span>Tamaño</span>
                  <span class="mono">{{ pct(p.scatter.sizeJitter) }}%</span>
                </label>
                <input
                  id="scatter-size"
                  type="range"
                  min="0"
                  max="100"
                  [value]="pct(p.scatter.sizeJitter)"
                  (input)="updateScatterPct('sizeJitter', $event)"
                />
              </div>

              <div class="slider-row">
                <label for="scatter-angle" class="slider-header">
                  <span>Ángulo</span>
                  <span class="mono">{{ angleDeg(p.scatter.angleJitterRad) }}°</span>
                </label>
                <input
                  id="scatter-angle"
                  type="range"
                  min="0"
                  max="180"
                  [value]="angleDeg(p.scatter.angleJitterRad)"
                  (input)="updateScatterAngle($event)"
                />
              </div>
            </div>
          </details>

          <details class="param-group">
            <summary>Grano de papel</summary>
            <div class="group-body">
              <label class="toggle-row">
                <span>Activar textura</span>
                <input
                  type="checkbox"
                  [checked]="p.grain.enabled"
                  (change)="updateGrainBool($event)"
                />
              </label>

              <label for="grain-select" class="field-label">Textura</label>
              <select
                id="grain-select"
                class="select-input"
                [value]="p.grain.builtinId"
                [disabled]="!p.grain.enabled"
                (change)="updateGrainId($event)"
              >
                @for (g of grainOptions; track g.id) {
                  <option [value]="g.id">{{ g.label }}</option>
                }
              </select>

              <div class="slider-row">
                <label for="grain-intensity" class="slider-header">
                  <span>Intensidad</span>
                  <span class="mono">{{ pct(p.grain.intensity) }}%</span>
                </label>
                <input
                  id="grain-intensity"
                  type="range"
                  min="0"
                  max="100"
                  [value]="pct(p.grain.intensity)"
                  [disabled]="!p.grain.enabled"
                  (input)="updateGrainIntensity($event)"
                />
              </div>

              <div class="slider-row">
                <label for="grain-scale" class="slider-header">
                  <span>Escala</span>
                  <span class="mono">{{ p.grain.scale.toFixed(2) }}×</span>
                </label>
                <input
                  id="grain-scale"
                  type="range"
                  min="25"
                  max="400"
                  step="5"
                  [value]="pct(p.grain.scale)"
                  [disabled]="!p.grain.enabled"
                  (input)="updateGrainScale($event)"
                />
              </div>
            </div>
          </details>

          <details class="param-group">
            <summary>Dinámicas (Lápiz / Ratón)</summary>
            <div class="group-body">
              <div class="sub-label">Presión → Tamaño</div>
              <div class="dual-row">
                <label class="slider-row">
                  <span class="slider-header"><span>Mín</span><span class="mono">{{ pct(p.dynamics.pressureToSize[1]) }}%</span></span>
                  <input type="range" min="0" max="100" [value]="pct(p.dynamics.pressureToSize[1])" (input)="updateCurve('pressureToSize', 1, $event)" />
                </label>
                <label class="slider-row">
                  <span class="slider-header"><span>Máx</span><span class="mono">{{ pct(p.dynamics.pressureToSize[3]) }}%</span></span>
                  <input type="range" min="0" max="100" [value]="pct(p.dynamics.pressureToSize[3])" (input)="updateCurve('pressureToSize', 3, $event)" />
                </label>
              </div>

              <div class="sub-label">Presión → Flujo</div>
              <div class="dual-row">
                <label class="slider-row">
                  <span class="slider-header"><span>Mín</span><span class="mono">{{ pct(p.dynamics.pressureToFlow[1]) }}%</span></span>
                  <input type="range" min="0" max="100" [value]="pct(p.dynamics.pressureToFlow[1])" (input)="updateCurve('pressureToFlow', 1, $event)" />
                </label>
                <label class="slider-row">
                  <span class="slider-header"><span>Máx</span><span class="mono">{{ pct(p.dynamics.pressureToFlow[3]) }}%</span></span>
                  <input type="range" min="0" max="100" [value]="pct(p.dynamics.pressureToFlow[3])" (input)="updateCurve('pressureToFlow', 3, $event)" />
                </label>
              </div>

              <div class="slider-row">
                <label for="tilt-round" class="slider-header">
                  <span>Inclinación → Redondez</span>
                  <span class="mono">{{ pct(p.dynamics.tiltToRoundness) }}%</span>
                </label>
                <input id="tilt-round" type="range" min="0" max="100" [value]="pct(p.dynamics.tiltToRoundness)" (input)="updateTiltRoundness($event)" />
              </div>

              <div class="sub-label">Velocidad ratón → Tamaño</div>
              <div class="dual-row">
                <label class="slider-row">
                  <span class="slider-header"><span>Lento</span><span class="mono">{{ pct(p.dynamics.velocityFallbackToSize[1]) }}%</span></span>
                  <input type="range" min="0" max="100" [value]="pct(p.dynamics.velocityFallbackToSize[1])" (input)="updateCurve('velocityFallbackToSize', 1, $event)" />
                </label>
                <label class="slider-row">
                  <span class="slider-header"><span>Rápido</span><span class="mono">{{ pct(p.dynamics.velocityFallbackToSize[3]) }}%</span></span>
                  <input type="range" min="0" max="100" [value]="pct(p.dynamics.velocityFallbackToSize[3])" (input)="updateCurve('velocityFallbackToSize', 3, $event)" />
                </label>
              </div>

              <div class="sub-label">Velocidad ratón → Opacidad</div>
              <div class="dual-row">
                <label class="slider-row">
                  <span class="slider-header"><span>Lento</span><span class="mono">{{ pct(p.dynamics.velocityFallbackToOpacity[1]) }}%</span></span>
                  <input type="range" min="0" max="100" [value]="pct(p.dynamics.velocityFallbackToOpacity[1])" (input)="updateCurve('velocityFallbackToOpacity', 1, $event)" />
                </label>
                <label class="slider-row">
                  <span class="slider-header"><span>Rápido</span><span class="mono">{{ pct(p.dynamics.velocityFallbackToOpacity[3]) }}%</span></span>
                  <input type="range" min="0" max="100" [value]="pct(p.dynamics.velocityFallbackToOpacity[3])" (input)="updateCurve('velocityFallbackToOpacity', 3, $event)" />
                </label>
              </div>
            </div>
          </details>
        </section>
      }
    </div>
  `,
  styles: `
    .brush-panel {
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

    .mini-link {
      border: none;
      background: transparent;
      color: var(--accent);
      font-size: 10.5px;
      padding: 0;
    }

    .mini-link:hover {
      color: var(--accent-hover);
      text-decoration: underline;
    }

    .color-row {
      display: flex;
      align-items: center;
      gap: 8px;
    }

    .color-picker {
      width: 30px;
      height: 24px;
      padding: 0;
      border: 1px solid var(--border-strong);
      border-radius: var(--radius-sm);
      background: transparent;
      cursor: pointer;
    }

    .color-hex {
      color: var(--text-secondary);
      font-size: 11px;
    }

    .swatch-row {
      display: flex;
      gap: 5px;
      flex-wrap: wrap;
    }

    .ink-swatch {
      width: 22px;
      height: 22px;
      border-radius: 5px;
      border: 1px solid rgba(255, 255, 255, 0.22);
      padding: 0;
    }

    .ink-swatch.active {
      border-color: var(--accent);
      box-shadow: 0 0 0 1.5px var(--accent);
    }

    .preset-list {
      display: flex;
      flex-direction: column;
      gap: 3px;
      max-height: 184px;
      overflow-y: auto;
    }

    .preset-item {
      display: grid;
      grid-template-columns: 18px 1fr auto;
      align-items: center;
      gap: 6px;
      padding: 5px 6px;
      border-radius: var(--radius-sm);
      border: 1px solid transparent;
      background: var(--bg-input);
      color: var(--text-secondary);
      font-size: 11px;
      text-align: left;
    }

    .preset-item:hover {
      border-color: var(--border-strong);
      color: var(--text-primary);
    }

    .preset-item.active {
      background: var(--accent-dim);
      border-color: var(--accent-border);
      color: var(--text-primary);
    }

    .preset-kind {
      display: grid;
      place-items: center;
      width: 16px;
      height: 16px;
      border-radius: 3px;
      font-family: var(--font-mono);
      font-size: 9.5px;
      font-weight: 700;
      background: rgba(56, 189, 248, 0.16);
      color: var(--accent);
    }

    .preset-kind.eraser {
      background: var(--warm-dim);
      color: var(--warm);
    }

    .preset-name {
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .preset-cat {
      font-size: 9.5px;
      color: var(--text-muted);
    }

    .preset-actions {
      display: grid;
      grid-template-columns: repeat(5, 1fr);
      gap: 4px;
    }

    .action-btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      height: 25px;
      padding: 0;
      border-radius: var(--radius-sm);
      border: 1px solid var(--border-strong);
      background: var(--bg-input);
      color: var(--text-secondary);
    }

    .action-btn:hover:not(:disabled) {
      color: var(--text-primary);
      border-color: var(--accent-border);
    }

    .action-btn.danger:hover:not(:disabled) {
      border-color: var(--danger);
      color: #fecaca;
    }

    .hidden-file {
      display: none;
    }

    .status-msg {
      font-size: 10.5px;
      color: var(--accent);
    }

    .status-msg.error {
      color: #fecaca;
    }

    .editor-head {
      display: flex;
      align-items: center;
      gap: 8px;
    }

    .tip-preview {
      width: 48px;
      height: 48px;
      border-radius: var(--radius-sm);
      border: 1px solid var(--border-subtle);
      background: var(--bg-input);
      flex-shrink: 0;
    }

    .tip-preview svg {
      width: 100%;
      height: 100%;
      display: block;
    }

    .name-wrap {
      flex: 1;
      min-width: 0;
      display: flex;
      flex-direction: column;
      gap: 3px;
    }

    .field-label {
      font-size: 10.5px;
      color: var(--text-muted);
    }

    .text-input,
    .select-input {
      width: 100%;
      height: 25px;
      padding: 0 6px;
      border-radius: var(--radius-sm);
      border: 1px solid var(--border-strong);
      background: var(--bg-input);
      color: var(--text-primary);
      font-size: 11px;
    }

    .param-group {
      border-top: 1px solid var(--border-subtle);
      padding-top: 6px;
    }

    .param-group summary {
      font-size: 11px;
      font-weight: 600;
      color: var(--text-primary);
      cursor: pointer;
      padding: 2px 0;
    }

    .group-body {
      display: flex;
      flex-direction: column;
      gap: 7px;
      padding-top: 6px;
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
      align-items: center;
    }

    .slider-row input[type='range'] {
      width: 100%;
      accent-color: var(--accent);
      margin: 0;
    }

    .dual-row {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 8px;
    }

    .sub-label {
      font-size: 10px;
      color: var(--text-muted);
      margin-top: 2px;
    }

    .toggle-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      font-size: 11px;
      color: var(--text-secondary);
      cursor: pointer;
    }

    .toggle-row input[type='checkbox'] {
      accent-color: var(--accent);
    }

    .mono {
      font-family: var(--font-mono);
    }
  `,
})
export class BrushPanelComponent {
  readonly engine = inject(WasmEngineService);

  readonly inkSwatches = INK_SWATCHES;
  readonly grainOptions = GRAIN_OPTIONS;

  readonly statusMessage = signal<string | null>(null);
  readonly statusError = signal(false);

  private readonly importInputRef = viewChild<ElementRef<HTMLInputElement>>('importInput');

  readonly canDeleteActive = computed(() => {
    const active = this.engine.activePreset();
    return !!active && !active.id.startsWith('builtin.') && this.engine.presets().length > 1;
  });

  readonly tipRadiusY = computed(() => {
    const roundness = this.engine.activePreset()?.tip.roundness ?? 1;
    return Math.max(1.5, 16 * roundness).toFixed(1);
  });

  readonly tipTransform = computed(() => {
    const deg = ((this.engine.activePreset()?.tip.angleRad ?? 0) * 180) / Math.PI;
    return `rotate(${deg.toFixed(1)} 24 24)`;
  });

  readonly hardnessStop = computed(() => {
    const hardness = this.engine.activePreset()?.tip.hardness ?? 0.7;
    return `${Math.round(Math.min(98, Math.max(5, hardness * 98)))}%`;
  });

  pct(value: number): number {
    return Math.round(value * 100);
  }

  angleDeg(rad: number): number {
    return Math.round((rad * 180) / Math.PI);
  }

  categoryLabel(cat: BrushCategory): string {
    return CATEGORY_LABELS[cat] ?? cat;
  }

  onColorInput(event: Event): void {
    const hex = (event.target as HTMLInputElement).value;
    this.engine.setBrushColorHex(hex);
  }

  onNameChange(event: Event): void {
    const name = (event.target as HTMLInputElement).value.trim();
    const active = this.engine.activePreset();
    if (!active || !name) return;
    this.commitPreset({ ...structuredClone(active), name });
  }

  updateStroke(key: 'sizePx', event: Event): void {
    const value = Number((event.target as HTMLInputElement).value);
    if (key === 'sizePx') {
      this.engine.setBrushSize(value);
    }
  }

  updateStrokePct(
    key: 'opacity' | 'flow' | 'spacing' | 'stabilizer',
    event: Event,
  ): void {
    const value = Number((event.target as HTMLInputElement).value) / 100;
    if (key === 'opacity') this.engine.setBrushOpacity(value);
    else if (key === 'flow') this.engine.setBrushFlow(value);
    else if (key === 'stabilizer') this.engine.setBrushStabilizer(value);
    else {
      const active = this.engine.activePreset();
      if (!active) return;
      const copy = structuredClone(active);
      copy.stroke.spacing = value;
      this.commitPreset(copy);
    }
  }

  updateStrokeBool(key: 'accumulatePerStroke', event: Event): void {
    const active = this.engine.activePreset();
    if (!active) return;
    const copy = structuredClone(active);
    copy.stroke[key] = (event.target as HTMLInputElement).checked;
    this.commitPreset(copy);
  }

  updateTipPct(key: 'hardness' | 'roundness', event: Event): void {
    const active = this.engine.activePreset();
    if (!active) return;
    const copy = structuredClone(active);
    copy.tip[key] = Number((event.target as HTMLInputElement).value) / 100;
    this.commitPreset(copy);
  }

  updateTipAngle(event: Event): void {
    const active = this.engine.activePreset();
    if (!active) return;
    const copy = structuredClone(active);
    copy.tip.angleRad = (Number((event.target as HTMLInputElement).value) * Math.PI) / 180;
    this.commitPreset(copy);
  }

  updateTipBool(key: 'followStrokeAngle', event: Event): void {
    const active = this.engine.activePreset();
    if (!active) return;
    const copy = structuredClone(active);
    copy.tip[key] = (event.target as HTMLInputElement).checked;
    this.commitPreset(copy);
  }

  updateScatterPct(key: 'positionJitter' | 'sizeJitter', event: Event): void {
    const active = this.engine.activePreset();
    if (!active) return;
    const copy = structuredClone(active);
    copy.scatter[key] = Number((event.target as HTMLInputElement).value) / 100;
    this.commitPreset(copy);
  }

  updateScatterAngle(event: Event): void {
    const active = this.engine.activePreset();
    if (!active) return;
    const copy = structuredClone(active);
    copy.scatter.angleJitterRad =
      (Number((event.target as HTMLInputElement).value) * Math.PI) / 180;
    this.commitPreset(copy);
  }

  updateGrainBool(event: Event): void {
    const active = this.engine.activePreset();
    if (!active) return;
    const copy = structuredClone(active);
    copy.grain.enabled = (event.target as HTMLInputElement).checked;
    this.commitPreset(copy);
  }

  updateGrainId(event: Event): void {
    const active = this.engine.activePreset();
    if (!active) return;
    const copy = structuredClone(active);
    copy.grain.builtinId = (event.target as HTMLSelectElement).value;
    this.commitPreset(copy);
  }

  updateGrainIntensity(event: Event): void {
    const active = this.engine.activePreset();
    if (!active) return;
    const copy = structuredClone(active);
    copy.grain.intensity = Number((event.target as HTMLInputElement).value) / 100;
    this.commitPreset(copy);
  }

  updateGrainScale(event: Event): void {
    const active = this.engine.activePreset();
    if (!active) return;
    const copy = structuredClone(active);
    copy.grain.scale = Number((event.target as HTMLInputElement).value) / 100;
    this.commitPreset(copy);
  }

  updateTiltRoundness(event: Event): void {
    const active = this.engine.activePreset();
    if (!active) return;
    const copy = structuredClone(active);
    copy.dynamics.tiltToRoundness = Number((event.target as HTMLInputElement).value) / 100;
    this.commitPreset(copy);
  }

  updateCurve(
    key:
      | 'pressureToSize'
      | 'pressureToFlow'
      | 'velocityFallbackToSize'
      | 'velocityFallbackToOpacity',
    index: 1 | 3,
    event: Event,
  ): void {
    const active = this.engine.activePreset();
    if (!active) return;
    const copy = structuredClone(active);
    copy.dynamics[key][index] = Number((event.target as HTMLInputElement).value) / 100;
    this.commitPreset(copy);
  }

  triggerImport(): void {
    this.importInputRef()?.nativeElement.click();
  }

  async onImportFile(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;

    const text = await file.text();
    const res = this.engine.importPresetJson(text);
    if (res.ok) {
      this.setStatus('Preset importado.', false);
    } else {
      this.setStatus(res.error, true);
    }
  }

  exportActive(): void {
    const active = this.engine.activePreset();
    if (!active) return;
    const json = this.engine.exportActivePresetJson();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${active.id.replace(/[^a-zA-Z0-9._-]/g, '_')}.json`;
    link.click();
    URL.revokeObjectURL(url);
    this.setStatus('JSON exportado.', false);
  }

  deleteActive(): void {
    const active = this.engine.activePreset();
    if (!active) return;
    if (this.engine.deletePreset(active.id)) {
      this.setStatus('Preset eliminado.', false);
    }
  }

  private commitPreset(preset: BrushPreset): void {
    this.engine.updateActivePreset(preset);
  }

  private setStatus(message: string, isError: boolean): void {
    this.statusMessage.set(message);
    this.statusError.set(isError);
  }
}
