import { Component, ElementRef, computed, inject, signal, viewChild } from '@angular/core';
import { BLUE_PENCIL_COLORS, type BlendMode } from '../../core/models';
import { WasmEngineService } from '../../core/wasm-engine.service';
import { IconComponent } from '../../shared/icon.component';

const BLEND_OPTIONS: ReadonlyArray<{ value: BlendMode; label: string }> = [
  { value: 'normal', label: 'Normal' },
  { value: 'multiply', label: 'Multiply' },
  { value: 'screen', label: 'Screen' },
  { value: 'overlay', label: 'Overlay' },
];

@Component({
  selector: 'app-layers-panel',
  imports: [IconComponent],
  template: `
    <div class="layers-panel">
      <section class="panel-section">
        <div class="section-header">
          <span class="section-title">Capas ({{ engine.layers().length }})</span>
          <div class="mini-actions">
            <button
              type="button"
              class="mini-btn"
              title="Añadir capa"
              aria-label="Añadir capa"
              (click)="engine.addLayer()"
            >
              <app-icon name="plus" [size]="13" />
            </button>
            <button
              type="button"
              class="mini-btn"
              title="Duplicar capa activa"
              aria-label="Duplicar capa activa"
              (click)="duplicateActive()"
            >
              <app-icon name="duplicate" [size]="13" />
            </button>
          </div>
        </div>

        @if (engine.activeLayer(); as active) {
          <div class="active-props">
            <div class="prop-row">
              <select
                class="select-input"
                aria-label="Modo de fusión"
                [value]="active.blendMode"
                (change)="onBlendChange($event)"
              >
                @for (opt of blendOptions; track opt.value) {
                  <option [value]="opt.value">{{ opt.label }}</option>
                }
              </select>
              <span class="mono opacity-val">{{ pct(active.opacity) }}%</span>
            </div>

            <input
              type="range"
              min="0"
              max="100"
              aria-label="Opacidad de capa"
              [value]="pct(active.opacity)"
              (input)="onOpacityInput($event)"
            />

            <div class="flag-row">
              <button
                type="button"
                class="flag-btn"
                [class.active]="active.alphaLock"
                title="Alpha Lock (bloquear transparencia)"
                aria-label="Bloquear transparencia (Alpha Lock)"
                (click)="engine.toggleLayerAlphaLock(engine.activeLayerIndex())"
              >
                <app-icon name="alpha-lock" [size]="14" />
              </button>
              <button
                type="button"
                class="flag-btn"
                [class.active]="active.clippingMask"
                [disabled]="engine.activeLayerIndex() === 0"
                title="Clipping Mask (recortar a la capa base)"
                aria-label="Máscara de recorte (Clipping Mask)"
                (click)="engine.toggleLayerClippingMask(engine.activeLayerIndex())"
              >
                <app-icon name="clipping-mask" [size]="14" />
              </button>
              <button
                type="button"
                class="flag-btn bp"
                [class.active]="active.bluePencilTint.enabled"
                title="Tinte no destructivo Blue Pencil"
                aria-label="Tinte no destructivo Blue Pencil"
                (click)="engine.toggleLayerBluePencil(engine.activeLayerIndex())"
              >
                <app-icon name="pencil" [size]="14" />
              </button>
              <button
                type="button"
                class="flag-btn"
                [class.active]="active.locked"
                [title]="active.locked ? 'Desbloquear edición en esta capa' : 'Bloquear edición en esta capa'"
                [attr.aria-label]="active.locked ? 'Desbloquear capa' : 'Bloquear capa'"
                (click)="engine.setLayerLocked(engine.activeLayerIndex(), !active.locked)"
              >
                <app-icon [name]="active.locked ? 'lock' : 'unlock'" [size]="14" />
              </button>
            </div>

            @if (active.bluePencilTint.enabled) {
              <div class="bp-controls">
                <div class="bp-colors">
                  @for (c of bpColors; track c.id) {
                    <button
                      type="button"
                      class="bp-swatch"
                      [class.active]="active.bluePencilTint.color.toLowerCase() === c.hex"
                      [style.background-color]="c.hex"
                      [title]="c.label"
                      (click)="setBpColor(c.hex)"
                    ></button>
                  }
                </div>
                <input
                  type="range"
                  min="10"
                  max="100"
                  aria-label="Intensidad Blue Pencil"
                  [value]="pct(active.bluePencilTint.strength)"
                  (input)="onBpStrengthInput($event)"
                />
              </div>
            }
          </div>
        }

        <div class="layer-list" role="listbox" aria-label="Pila de capas">
          @for (entry of layersTopDown(); track entry.layer.uid) {
            <div
              class="layer-item"
              role="option"
              [attr.aria-selected]="engine.activeLayerIndex() === entry.index"
              [class.active]="engine.activeLayerIndex() === entry.index"
              [class.hidden-layer]="!entry.layer.visible"
              (click)="engine.selectLayer(entry.index)"
            >
              <button
                type="button"
                class="icon-btn"
                [title]="entry.layer.visible ? 'Ocultar capa' : 'Mostrar capa'"
                [attr.aria-label]="entry.layer.visible ? 'Ocultar capa' : 'Mostrar capa'"
                (click)="toggleVisible(entry.index, $event)"
              >
                <app-icon [name]="entry.layer.visible ? 'eye' : 'eye-off'" [size]="13" />
              </button>

              @if (editingIndex() === entry.index) {
                <input
                  type="text"
                  class="rename-input"
                  [value]="entry.layer.name"
                  (click)="$event.stopPropagation()"
                  (blur)="commitRename(entry.index, $event)"
                  (keydown.enter)="commitRename(entry.index, $event)"
                  (keydown.escape)="editingIndex.set(null)"
                />
              } @else {
                <span
                  class="layer-name"
                  (dblclick)="startRename(entry.index, $event)"
                >
                  @if (entry.layer.clippingMask) {
                    <app-icon name="clipping-mask" [size]="11" class="clip-arrow" />
                  }
                  {{ entry.layer.name }}
                </span>
              }

              <span class="layer-tags">
                @if (entry.layer.bluePencilTint.enabled) {
                  <span class="tag bp" title="Tinte Blue Pencil activo">
                    <app-icon name="pencil" [size]="10" />
                  </span>
                }
                @if (entry.layer.alphaLock) {
                  <span class="tag" title="Alpha Lock activo">
                    <app-icon name="alpha-lock" [size]="10" />
                  </span>
                }
                @if (entry.layer.locked) {
                  <span class="tag lock" title="Capa bloqueada">
                    <app-icon name="lock" [size]="10" />
                  </span>
                }
              </span>
            </div>
          }
        </div>

        <div class="stack-actions">
          <button
            type="button"
            class="mini-btn"
            [disabled]="engine.activeLayerIndex() >= engine.layers().length - 1"
            title="Subir capa"
            aria-label="Subir capa"
            (click)="moveActive(1)"
          >
            <app-icon name="up" [size]="13" />
          </button>
          <button
            type="button"
            class="mini-btn"
            [disabled]="engine.activeLayerIndex() <= 0"
            title="Bajar capa"
            aria-label="Bajar capa"
            (click)="moveActive(-1)"
          >
            <app-icon name="down" [size]="13" />
          </button>
          <button
            type="button"
            class="mini-btn"
            [disabled]="engine.activeLayerIndex() <= 0"
            title="Combinar con capa inferior"
            aria-label="Combinar con capa inferior"
            (click)="engine.mergeLayerDown(engine.activeLayerIndex())"
          >
            <app-icon name="merge-down" [size]="13" />
          </button>
          <button
            type="button"
            class="mini-btn danger"
            [disabled]="engine.layers().length <= 1"
            title="Eliminar capa activa"
            aria-label="Eliminar capa activa"
            (click)="engine.deleteLayer(engine.activeLayerIndex())"
          >
            <app-icon name="trash" [size]="13" />
          </button>
        </div>
      </section>

      <section class="panel-section">
        <div class="section-header">
          <span class="section-title">Referencias ({{ engine.references().items.length }})</span>
          <div class="mini-actions">
            <label class="inline-check" title="Mostrar/ocultar todas las referencias">
              <input
                type="checkbox"
                [checked]="engine.references().visible"
                (change)="onRefsVisibleChange($event)"
              />
              <span>Ver</span>
            </label>
            <button
              type="button"
              class="mini-btn"
              [class.active]="engine.references().aboveLayers"
              title="Colocar referencias encima o debajo de las capas"
              (click)="engine.setReferencesAboveLayers(!engine.references().aboveLayers)"
            >
              {{ engine.references().aboveLayers ? 'Arriba' : 'Debajo' }}
            </button>
          </div>
        </div>

        <button type="button" class="panel-btn full" (click)="triggerRefImport()">
          + Importar imagen (PNG / JPG / WebP)
        </button>
        <input
          #refInput
          type="file"
          accept="image/png,image/jpeg,image/webp"
          multiple
          class="hidden-file"
          (change)="onRefFilesSelected($event)"
        />

        @if (engine.references().items.length > 0) {
          <div class="ref-list">
            @for (ref of engine.references().items; track ref.id) {
              <div
                class="ref-item"
                [class.active]="engine.selectedReferenceId() === ref.id"
                (click)="engine.selectReference(ref.id)"
              >
                <div class="ref-head">
                  <span class="ref-label">{{ ref.label }}</span>
                  <div class="ref-mini-btns">
                    <button
                      type="button"
                      class="icon-btn"
                      [class.active]="ref.flipX"
                      title="Voltear referencia horizontalmente"
                      aria-label="Voltear referencia horizontalmente"
                      (click)="toggleRefFlip(ref.id, $event)"
                    >
                      <app-icon name="flip-h" [size]="12" />
                    </button>
                    <button
                      type="button"
                      class="icon-btn"
                      [class.active]="ref.locked"
                      [title]="ref.locked ? 'Desbloquear referencia' : 'Bloquear referencia'"
                      [attr.aria-label]="ref.locked ? 'Desbloquear referencia' : 'Bloquear referencia'"
                      (click)="toggleRefLock(ref.id, $event)"
                    >
                      <app-icon [name]="ref.locked ? 'lock' : 'unlock'" [size]="12" />
                    </button>
                    <button
                      type="button"
                      class="icon-btn"
                      [title]="ref.visible ? 'Ocultar referencia' : 'Mostrar referencia'"
                      [attr.aria-label]="ref.visible ? 'Ocultar referencia' : 'Mostrar referencia'"
                      (click)="toggleRefVis(ref.id, $event)"
                    >
                      <app-icon [name]="ref.visible ? 'eye' : 'eye-off'" [size]="12" />
                    </button>
                    <button
                      type="button"
                      class="icon-btn danger"
                      title="Eliminar referencia"
                      aria-label="Eliminar referencia"
                      (click)="removeRef(ref.id, $event)"
                    >
                      <app-icon name="trash" [size]="12" />
                    </button>
                  </div>
                </div>
                <div class="ref-opacity" (click)="$event.stopPropagation()">
                  <input
                    type="range"
                    min="5"
                    max="100"
                    [value]="pct(ref.opacity)"
                    (input)="onRefOpacity(ref.id, $event)"
                  />
                  <span class="mono">{{ pct(ref.opacity) }}%</span>
                </div>
              </div>
            }
          </div>
        } @else {
          <p class="empty-hint">Arrastra imágenes PNG/JPG/WebP al lienzo para usarlas de referencia.</p>
        }
      </section>
    </div>
  `,
  styles: `
    .layers-panel {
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
      gap: 6px;
    }

    .section-title {
      font-size: 10.5px;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      color: var(--text-muted);
    }

    .mini-actions {
      display: flex;
      align-items: center;
      gap: 4px;
    }

    .stack-actions {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: 4px;
    }

    .mini-btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-width: 24px;
      height: 24px;
      padding: 0 6px;
      border-radius: var(--radius-sm);
      border: 1px solid var(--border-strong);
      background: var(--bg-input);
      color: var(--text-secondary);
      font-size: 10.5px;
    }

    .mini-btn:hover:not(:disabled) {
      color: var(--text-primary);
      border-color: var(--accent-border);
    }

    .mini-btn.active {
      background: var(--accent-dim);
      border-color: var(--accent-border);
      color: var(--accent);
    }

    .mini-btn.danger:hover:not(:disabled) {
      border-color: var(--danger);
      color: #fecaca;
    }

    .mini-btn.flex1 {
      flex: 1;
    }

    .active-props {
      display: flex;
      flex-direction: column;
      gap: 6px;
      padding-bottom: 6px;
      border-bottom: 1px solid var(--border-subtle);
    }

    .prop-row {
      display: flex;
      align-items: center;
      gap: 8px;
    }

    .select-input {
      flex: 1;
      height: 24px;
      padding: 0 6px;
      border-radius: var(--radius-sm);
      border: 1px solid var(--border-strong);
      background: var(--bg-input);
      color: var(--text-primary);
      font-size: 11px;
    }

    .opacity-val {
      width: 34px;
      text-align: right;
      font-size: 10.5px;
      color: var(--text-secondary);
    }

    input[type='range'] {
      width: 100%;
      accent-color: var(--accent);
      margin: 0;
    }

    .flag-row {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: 4px;
    }

    .flag-btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      height: 24px;
      border-radius: var(--radius-sm);
      border: 1px solid var(--border-strong);
      background: var(--bg-input);
      color: var(--text-secondary);
    }

    .flag-btn.active {
      background: var(--accent-dim);
      border-color: var(--accent-border);
      color: var(--accent);
    }

    .flag-btn.bp.active {
      background: rgba(47, 125, 225, 0.22);
      border-color: rgba(47, 125, 225, 0.65);
      color: #7cc0ff;
    }

    .bp-controls {
      display: flex;
      align-items: center;
      gap: 8px;
    }

    .bp-colors {
      display: flex;
      gap: 4px;
      flex-shrink: 0;
    }

    .bp-swatch {
      width: 18px;
      height: 18px;
      border-radius: 4px;
      border: 1px solid rgba(255, 255, 255, 0.25);
      padding: 0;
    }

    .bp-swatch.active {
      box-shadow: 0 0 0 1.5px #fff;
    }

    .layer-list {
      display: flex;
      flex-direction: column;
      gap: 3px;
      max-height: 210px;
      overflow-y: auto;
    }

    .layer-item {
      display: grid;
      grid-template-columns: 22px 1fr auto;
      align-items: center;
      gap: 6px;
      padding: 4px 6px;
      border-radius: var(--radius-sm);
      border: 1px solid transparent;
      background: var(--bg-input);
      color: var(--text-primary);
      font-size: 11px;
      cursor: pointer;
    }

    .layer-item.active {
      background: var(--accent-dim);
      border-color: var(--accent-border);
    }

    .layer-item.hidden-layer {
      opacity: 0.52;
    }

    .layer-name {
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .clip-arrow {
      display: inline-flex;
      vertical-align: middle;
      color: var(--accent);
      margin-right: 3px;
    }

    .rename-input {
      height: 20px;
      padding: 0 4px;
      border-radius: 3px;
      border: 1px solid var(--accent);
      background: var(--bg-panel);
      color: var(--text-primary);
      font-size: 11px;
      width: 100%;
    }

    .layer-tags {
      display: inline-flex;
      gap: 3px;
    }

    .tag {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      padding: 2px;
      border-radius: 3px;
      background: rgba(255, 255, 255, 0.08);
      color: var(--text-secondary);
    }

    .tag.bp {
      color: #7cc0ff;
      background: rgba(47, 125, 225, 0.22);
    }

    .tag.lock {
      color: var(--warm-hover);
    }

    .icon-btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 20px;
      height: 20px;
      border: 1px solid transparent;
      border-radius: 3px;
      background: transparent;
      color: var(--text-secondary);
      padding: 0;
    }

    .icon-btn:hover {
      background: var(--bg-surface-hover);
      color: var(--text-primary);
    }

    .icon-btn.active {
      color: var(--accent);
      border-color: var(--accent-border);
    }

    .icon-btn.danger:hover {
      color: #fecaca;
    }

    .inline-check {
      display: inline-flex;
      align-items: center;
      gap: 3px;
      font-size: 10.5px;
      color: var(--text-secondary);
      cursor: pointer;
    }

    .inline-check input {
      accent-color: var(--accent);
    }

    .panel-btn.full {
      width: 100%;
      height: 25px;
      border-radius: var(--radius-sm);
      border: 1px solid var(--border-strong);
      background: var(--bg-input);
      color: var(--text-primary);
      font-size: 10.5px;
    }

    .panel-btn.full:hover {
      border-color: var(--accent-border);
    }

    .hidden-file {
      display: none;
    }

    .ref-list {
      display: flex;
      flex-direction: column;
      gap: 5px;
      max-height: 180px;
      overflow-y: auto;
    }

    .ref-item {
      padding: 5px 6px;
      border-radius: var(--radius-sm);
      border: 1px solid transparent;
      background: var(--bg-input);
      display: flex;
      flex-direction: column;
      gap: 4px;
      cursor: pointer;
    }

    .ref-item.active {
      border-color: var(--accent-border);
      background: var(--accent-dim);
    }

    .ref-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 4px;
    }

    .ref-label {
      font-size: 10.5px;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .ref-mini-btns {
      display: inline-flex;
      gap: 2px;
      flex-shrink: 0;
    }

    .ref-opacity {
      display: grid;
      grid-template-columns: 1fr auto;
      align-items: center;
      gap: 6px;
      font-size: 10px;
      color: var(--text-secondary);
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
export class LayersPanelComponent {
  readonly engine = inject(WasmEngineService);
  readonly blendOptions = BLEND_OPTIONS;
  readonly bpColors = BLUE_PENCIL_COLORS;
  readonly editingIndex = signal<number | null>(null);

  private readonly refInputRef = viewChild<ElementRef<HTMLInputElement>>('refInput');

  readonly layersTopDown = computed(() => {
    const list = this.engine.layers();
    const out = [];
    for (let i = list.length - 1; i >= 0; i--) {
      out.push({ index: i, layer: list[i] });
    }
    return out;
  });

  pct(value: number): number {
    return Math.round(value * 100);
  }

  duplicateActive(): void {
    this.engine.duplicateLayer(this.engine.activeLayerIndex());
  }

  moveActive(delta: number): void {
    const from = this.engine.activeLayerIndex();
    this.engine.reorderLayer(from, from + delta);
  }

  toggleVisible(index: number, event: Event): void {
    event.stopPropagation();
    const layer = this.engine.layers()[index];
    if (layer) {
      this.engine.setLayerVisible(index, !layer.visible);
    }
  }

  startRename(index: number, event: Event): void {
    event.stopPropagation();
    this.editingIndex.set(index);
  }

  commitRename(index: number, event: Event): void {
    const name = (event.target as HTMLInputElement).value.trim();
    if (name) {
      this.engine.setLayerName(index, name);
    }
    this.editingIndex.set(null);
  }

  onBlendChange(event: Event): void {
    const mode = (event.target as HTMLSelectElement).value as BlendMode;
    this.engine.setLayerBlendMode(this.engine.activeLayerIndex(), mode);
  }

  onOpacityInput(event: Event): void {
    const val = Number((event.target as HTMLInputElement).value) / 100;
    this.engine.setLayerOpacity(this.engine.activeLayerIndex(), val);
  }

  setBpColor(hex: string): void {
    const active = this.engine.activeLayer();
    if (!active) return;
    this.engine.setLayerBluePencil(
      this.engine.activeLayerIndex(),
      true,
      hex,
      active.bluePencilTint.strength,
    );
  }

  onBpStrengthInput(event: Event): void {
    const active = this.engine.activeLayer();
    if (!active) return;
    const val = Number((event.target as HTMLInputElement).value) / 100;
    this.engine.setLayerBluePencil(
      this.engine.activeLayerIndex(),
      true,
      active.bluePencilTint.color,
      val,
    );
  }

  onRefsVisibleChange(event: Event): void {
    this.engine.setReferencesVisible((event.target as HTMLInputElement).checked);
  }

  triggerRefImport(): void {
    this.refInputRef()?.nativeElement.click();
  }

  async onRefFilesSelected(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    if (input.files && input.files.length > 0) {
      await this.engine.importReferenceFiles(input.files);
    }
    input.value = '';
  }

  toggleRefFlip(id: string, event: Event): void {
    event.stopPropagation();
    this.engine.toggleReferenceFlipX(id);
  }

  toggleRefLock(id: string, event: Event): void {
    event.stopPropagation();
    this.engine.toggleReferenceLocked(id);
  }

  toggleRefVis(id: string, event: Event): void {
    event.stopPropagation();
    this.engine.toggleReferenceVisible(id);
  }

  removeRef(id: string, event: Event): void {
    event.stopPropagation();
    this.engine.removeReference(id);
  }

  onRefOpacity(id: string, event: Event): void {
    const val = Number((event.target as HTMLInputElement).value) / 100;
    this.engine.setReferenceOpacity(id, val);
  }
}
