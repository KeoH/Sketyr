import { Component, computed, inject, input, output } from '@angular/core';
import { WasmEngineService } from '../../core/wasm-engine.service';

@Component({
  selector: 'app-quick-popover',
  template: `
    <div
      class="quick-popover-backdrop"
      (pointerdown)="dismiss.emit()"
      (contextmenu)="$event.preventDefault(); dismiss.emit()"
    >
      <div
        class="quick-popover"
        [style.left.px]="clampedPos().x"
        [style.top.px]="clampedPos().y"
        (pointerdown)="$event.stopPropagation()"
        (contextmenu)="$event.preventDefault(); $event.stopPropagation()"
      >
        <div class="pop-title">Acceso rápido</div>

        <div class="fav-grid">
          @for (preset of favoritePresets(); track preset.id) {
            <button
              type="button"
              class="fav-btn"
              [class.active]="engine.activePreset()?.id === preset.id"
              (click)="pickPreset(preset.id)"
            >
              {{ preset.name }}
            </button>
          }
        </div>

        @if (engine.activePreset(); as p) {
          <label class="pop-slider">
            <span><span>Tamaño</span><span class="mono">{{ p.stroke.sizePx.toFixed(1) }}px</span></span>
            <input
              type="range"
              [min]="p.stroke.minSizePx"
              [max]="p.stroke.maxSizePx"
              step="0.5"
              [value]="p.stroke.sizePx"
              (input)="onSizeInput($event)"
            />
          </label>

          <label class="pop-slider">
            <span><span>Opacidad</span><span class="mono">{{ pct(p.stroke.opacity) }}%</span></span>
            <input
              type="range"
              min="1"
              max="100"
              [value]="pct(p.stroke.opacity)"
              (input)="onOpacityInput($event)"
            />
          </label>
        }

        <div class="toggle-grid">
          <button
            type="button"
            class="tog-btn"
            [class.active]="engine.symmetry().enabled"
            (click)="engine.toggleSymmetry()"
          >
            Simetría
          </button>
          <button
            type="button"
            class="tog-btn warm"
            [class.active]="engine.silhouetteTest()"
            (click)="engine.toggleSilhouetteTest()"
          >
            Silueta
          </button>
          <button
            type="button"
            class="tog-btn"
            [class.active]="engine.camera().flipX"
            (click)="engine.toggleFlipX()"
          >
            Voltear H
          </button>
          <button
            type="button"
            class="tog-btn"
            [class.active]="engine.activeLayer()?.bluePencilTint?.enabled"
            (click)="toggleBluePencil()"
          >
            Blue Pencil
          </button>
        </div>

        <div class="hist-row">
          <button
            type="button"
            class="hist-btn"
            [disabled]="!engine.history().canUndo"
            (click)="engine.undo()"
          >
            Deshacer
          </button>
          <button
            type="button"
            class="hist-btn"
            [disabled]="!engine.history().canRedo"
            (click)="engine.redo()"
          >
            Rehacer
          </button>
        </div>
      </div>
    </div>
  `,
  styles: `
    .quick-popover-backdrop {
      position: fixed;
      inset: 0;
      z-index: 60;
      background: transparent;
    }

    .quick-popover {
      position: fixed;
      width: 248px;
      padding: 10px;
      border-radius: var(--radius-lg);
      background: rgba(19, 23, 34, 0.96);
      border: 1px solid var(--border-strong);
      box-shadow: 0 18px 42px rgba(0, 0, 0, 0.55);
      backdrop-filter: blur(10px);
      display: flex;
      flex-direction: column;
      gap: 8px;
      color: var(--text-primary);
    }

    .pop-title {
      font-size: 10px;
      font-weight: 600;
      letter-spacing: 0.06em;
      text-transform: uppercase;
      color: var(--text-muted);
    }

    .fav-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 4px;
    }

    .fav-btn {
      height: 25px;
      padding: 0 6px;
      border-radius: var(--radius-sm);
      border: 1px solid var(--border-subtle);
      background: var(--bg-input);
      color: var(--text-secondary);
      font-size: 10.5px;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      text-align: left;
    }

    .fav-btn:hover {
      color: var(--text-primary);
      border-color: var(--border-strong);
    }

    .fav-btn.active {
      background: var(--accent-dim);
      border-color: var(--accent-border);
      color: var(--accent);
    }

    .pop-slider {
      display: flex;
      flex-direction: column;
      gap: 2px;
      font-size: 10.5px;
      color: var(--text-secondary);
    }

    .pop-slider > span {
      display: flex;
      justify-content: space-between;
    }

    .pop-slider input[type='range'] {
      width: 100%;
      accent-color: var(--accent);
      margin: 0;
    }

    .toggle-grid,
    .hist-row {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 4px;
    }

    .tog-btn,
    .hist-btn {
      height: 24px;
      border-radius: var(--radius-sm);
      border: 1px solid var(--border-strong);
      background: var(--bg-surface);
      color: var(--text-secondary);
      font-size: 10.5px;
    }

    .tog-btn.active {
      background: var(--accent-dim);
      border-color: var(--accent-border);
      color: var(--accent);
    }

    .tog-btn.warm.active {
      background: var(--warm-dim);
      border-color: var(--warm-border);
      color: var(--warm-hover);
    }

    .mono {
      font-family: var(--font-mono);
    }
  `,
})
export class QuickPopoverComponent {
  readonly engine = inject(WasmEngineService);

  readonly x = input.required<number>();
  readonly y = input.required<number>();
  readonly dismiss = output<void>();

  readonly favoritePresets = computed(() => this.engine.presets().slice(0, 6));

  readonly clampedPos = computed(() => {
    const w = 248;
    const h = 300;
    const maxX = Math.max(8, (typeof window !== 'undefined' ? window.innerWidth : 1280) - w - 8);
    const maxY = Math.max(8, (typeof window !== 'undefined' ? window.innerHeight : 720) - h - 8);
    return {
      x: Math.min(maxX, Math.max(8, this.x())),
      y: Math.min(maxY, Math.max(8, this.y())),
    };
  });

  pct(v: number): number {
    return Math.round(v * 100);
  }

  pickPreset(id: string): void {
    this.engine.selectPreset(id);
    this.dismiss.emit();
  }

  onSizeInput(event: Event): void {
    this.engine.setBrushSize(Number((event.target as HTMLInputElement).value));
  }

  onOpacityInput(event: Event): void {
    this.engine.setBrushOpacity(Number((event.target as HTMLInputElement).value) / 100);
  }

  toggleBluePencil(): void {
    this.engine.toggleLayerBluePencil(this.engine.activeLayerIndex());
  }
}
