import {
  AfterViewInit,
  Component,
  ElementRef,
  OnDestroy,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import type {
  ExportFrameState,
  HeadRuler,
  ReferenceImageState,
  TransformParams,
} from '../../core/models';
import { WasmEngineService } from '../../core/wasm-engine.service';
import { mirrorPointLinear, transformSelectionPoint, worldToScreen } from '../../engine/camera-math';
import { extractPointerSamples } from '../../engine/input-manager';
import { WebGL2CanvasRenderer, type TileProvider } from '../../engine/webgl2-canvas.renderer';
import { QuickPopoverComponent } from './quick-popover.component';

export interface CursorWorldInfo {
  worldX: number;
  worldY: number;
  tileX: number;
  tileY: number;
}

type OverlayDragMode =
  | null
  | 'sym-origin'
  | 'sym-rotate'
  | 'guide-h'
  | 'ruler-move'
  | 'ruler-top'
  | 'ruler-bottom'
  | 'transform-move'
  | 'transform-scale'
  | 'transform-rotate'
  | 'ref-move'
  | 'ref-scale'
  | 'ref-rotate'
  | 'frame-move'
  | 'frame-resize';

interface LassoPreviewState {
  worldPoints: number[];
  subtract: boolean;
  isTransform: boolean;
}

@Component({
  selector: 'app-viewport',
  imports: [QuickPopoverComponent],
  template: `
    <div
      class="viewport"
      [class.drawing-tool]="isDrawingTool()"
      [class.lasso-tool]="isLassoTool()"
      [class.placing-axis]="engine.placingSymmetryAxis()"
      [class.pan-tool]="isPanTool() || spaceHeld()"
      [class.panning]="isPanning()"
      [class.rotating]="isRotating()"
      [class.rotate-mode]="rotateKeyHeld()"
      [class.drop-active]="dropActive()"
      (pointerdown)="onPointerDown($event)"
      (pointermove)="onPointerMove($event)"
      (pointerup)="onPointerUp($event)"
      (pointercancel)="onPointerUp($event)"
      (pointerleave)="onPointerLeave()"
      (wheel)="onWheel($event)"
      (contextmenu)="onContextMenu($event)"
      (dragover)="onDragOver($event)"
      (dragleave)="onDragLeave()"
      (drop)="onDrop($event)"
    >
      <canvas #glCanvas class="gl-canvas"></canvas>

      <svg class="canvas-overlay" [attr.viewBox]="'0 0 ' + viewportSize().w + ' ' + viewportSize().h">
        <!-- Proportion Guides -->
        @if (engine.guides().visible) {
          @for (g of horizontalGuideViews(); track g.id) {
            <g class="guide-group">
              <line
                [attr.x1]="g.x1"
                [attr.y1]="g.y1"
                [attr.x2]="g.x2"
                [attr.y2]="g.y2"
                class="guide-line"
              />
              <g
                class="overlay-handle guide-pill"
                [attr.transform]="'translate(' + g.labelX + ',' + g.labelY + ')'"
                (pointerdown)="startHorizontalGuideDrag(g.id, $event)"
              >
                <rect x="0" y="-10" width="76" height="20" rx="4" />
                <text x="8" y="4">{{ g.label }}</text>
              </g>
            </g>
          }

          @for (r of headRulerViews(); track r.id) {
            <g class="ruler-group">
              <line
                [attr.x1]="r.top.x"
                [attr.y1]="r.top.y"
                [attr.x2]="r.bottom.x"
                [attr.y2]="r.bottom.y"
                class="ruler-spine"
              />
              @for (tick of r.ticks; track tick.index) {
                <line
                  [attr.x1]="tick.x1"
                  [attr.y1]="tick.y1"
                  [attr.x2]="tick.x2"
                  [attr.y2]="tick.y2"
                  class="ruler-tick"
                />
                @if (tick.label) {
                  <text
                    [attr.x]="tick.labelX"
                    [attr.y]="tick.labelY"
                    class="ruler-num"
                  >
                    {{ tick.label }}
                  </text>
                }
              }
              <circle
                [attr.cx]="r.mid.x"
                [attr.cy]="r.mid.y"
                r="6"
                class="overlay-handle ruler-handle"
                (pointerdown)="startRulerDrag(r.ruler, 'ruler-move', $event)"
              />
              <circle
                [attr.cx]="r.top.x"
                [attr.cy]="r.top.y"
                r="5.5"
                class="overlay-handle ruler-cap"
                (pointerdown)="startRulerDrag(r.ruler, 'ruler-top', $event)"
              />
              <circle
                [attr.cx]="r.bottom.x"
                [attr.cy]="r.bottom.y"
                r="5.5"
                class="overlay-handle ruler-cap"
                (pointerdown)="startRulerDrag(r.ruler, 'ruler-bottom', $event)"
              />
            </g>
          }
        }

        <!-- Symmetry Overlay -->
        @if (engine.symmetry().enabled) {
          @for (line of symmetryLines(); track $index) {
            <line
              [attr.x1]="line.x1"
              [attr.y1]="line.y1"
              [attr.x2]="line.x2"
              [attr.y2]="line.y2"
              class="sym-line"
            />
          }
          @if (symmetryHandles(); as sh) {
            <circle
              [attr.cx]="sh.origin.x"
              [attr.cy]="sh.origin.y"
              r="7"
              class="overlay-handle sym-origin"
              (pointerdown)="startSymmetryDrag('sym-origin', $event)"
            />
            <circle
              [attr.cx]="sh.rotA.x"
              [attr.cy]="sh.rotA.y"
              r="5.5"
              class="overlay-handle sym-rot"
              (pointerdown)="startSymmetryDrag('sym-rotate', $event)"
            />
            <circle
              [attr.cx]="sh.rotB.x"
              [attr.cy]="sh.rotB.y"
              r="5.5"
              class="overlay-handle sym-rot"
              (pointerdown)="startSymmetryDrag('sym-rotate', $event)"
            />
          }
        }

        <!-- 2-point Symmetry Placement Preview -->
        @if (twoPointPreview(); as tp) {
          <line
            [attr.x1]="tp.a.x"
            [attr.y1]="tp.a.y"
            [attr.x2]="tp.b.x"
            [attr.y2]="tp.b.y"
            class="sym-preview-line"
          />
          <circle [attr.cx]="tp.a.x" [attr.cy]="tp.a.y" r="5" class="sym-origin" />
        }

        <!-- Live Lasso Preview -->
        @if (lassoPreviewSvg(); as lp) {
          <polygon
            [attr.points]="lp.primary"
            class="lasso-poly"
            [class.subtract]="lp.subtract"
            [class.transform]="lp.isTransform"
          />
          @if (lp.mirrored) {
            <polygon
              [attr.points]="lp.mirrored"
              class="lasso-poly mirrored"
              [class.subtract]="lp.subtract"
            />
          }
        }

        <!-- Quick Transform Gizmo -->
        @if (transformGizmo(); as gz) {
          <g class="gizmo-group">
            <polygon
              [attr.points]="gz.poly"
              class="overlay-handle gizmo-box"
              (pointerdown)="startTransformDrag('transform-move', $event)"
            />
            <line
              [attr.x1]="gz.topMid.x"
              [attr.y1]="gz.topMid.y"
              [attr.x2]="gz.rotHandle.x"
              [attr.y2]="gz.rotHandle.y"
              class="gizmo-stem"
            />
            <circle
              [attr.cx]="gz.rotHandle.x"
              [attr.cy]="gz.rotHandle.y"
              r="6"
              class="overlay-handle gizmo-rot"
              (pointerdown)="startTransformDrag('transform-rotate', $event)"
            />
            @for (c of gz.corners; track $index) {
              <rect
                [attr.x]="c.x - 5"
                [attr.y]="c.y - 5"
                width="10"
                height="10"
                rx="2"
                class="overlay-handle gizmo-corner"
                (pointerdown)="startTransformDrag('transform-scale', $event)"
              />
            }
          </g>
        }

        <!-- Export Frames Overlay -->
        @for (fv of exportFrameViews(); track fv.id) {
          <g class="export-frame-group" [class.selected]="engine.selectedExportFrameId() === fv.id">
            <polygon [attr.points]="fv.poly" class="export-frame-box" />
            <g
              class="overlay-handle export-frame-pill"
              [attr.transform]="'translate(' + fv.labelPos.x + ',' + (fv.labelPos.y - 22) + ')'"
              (pointerdown)="startFrameDrag(fv.frame, 'frame-move', $event)"
            >
              <rect x="0" y="0" width="144" height="18" rx="3" />
              <text x="6" y="13">{{ fv.label }}</text>
            </g>
            <rect
              [attr.x]="fv.resizePos.x - 5"
              [attr.y]="fv.resizePos.y - 5"
              width="10"
              height="10"
              rx="2"
              class="overlay-handle export-frame-resize"
              (pointerdown)="startFrameDrag(fv.frame, 'frame-resize', $event)"
            />
          </g>
        }

        <!-- Floating Reference Gizmo -->
        @if (referenceGizmo(); as rg) {
          <g class="gizmo-group ref-gizmo">
            <polygon
              [attr.points]="rg.poly"
              class="overlay-handle ref-box"
              (pointerdown)="startRefDrag(rg.ref, 'ref-move', $event)"
            />
            <line
              [attr.x1]="rg.topMid.x"
              [attr.y1]="rg.topMid.y"
              [attr.x2]="rg.rotHandle.x"
              [attr.y2]="rg.rotHandle.y"
              class="ref-stem"
            />
            <circle
              [attr.cx]="rg.rotHandle.x"
              [attr.cy]="rg.rotHandle.y"
              r="6"
              class="overlay-handle ref-rot"
              (pointerdown)="startRefDrag(rg.ref, 'ref-rotate', $event)"
            />
            @for (c of rg.corners; track $index) {
              <rect
                [attr.x]="c.x - 5"
                [attr.y]="c.y - 5"
                width="10"
                height="10"
                rx="2"
                class="overlay-handle gizmo-corner"
                (pointerdown)="startRefDrag(rg.ref, 'ref-scale', $event)"
              />
            }
          </g>
        }
      </svg>

      @if (engine.placingSymmetryAxis()) {
        <div class="floating-banner">
          {{ twoPointStart() ? 'Haz clic en el segundo punto del eje (Shift: 45°)' : 'Haz clic en el primer punto del eje de simetría' }}
          <button type="button" class="banner-btn" (click)="cancelTwoPoint()">Cancelar</button>
        </div>
      }

      @if (engine.floatingSelection()) {
        <div class="floating-banner transform-bar">
          <button type="button" class="banner-btn" (click)="engine.flipTransformX()">Voltear H</button>
          <button type="button" class="banner-btn" (click)="engine.flipTransformY()">Voltear V</button>
          <button type="button" class="banner-btn primary" (click)="engine.commitTransform()">
            Aplicar <kbd>Enter</kbd>
          </button>
          <button type="button" class="banner-btn" (click)="engine.cancelTransform()">
            Cancelar <kbd>Esc</kbd>
          </button>
        </div>
      } @else if (selectedRef(); as sref) {
        <div class="floating-banner ref-bar">
          <span class="ref-banner-name">{{ sref.label }}</span>
          <button type="button" class="banner-btn" (click)="engine.toggleReferenceFlipX(sref.id)">Voltear H</button>
          <button type="button" class="banner-btn" (click)="engine.toggleReferenceLocked(sref.id)">
            {{ sref.locked ? 'Desbloquear' : 'Bloquear' }}
          </button>
          <button type="button" class="banner-btn primary" (click)="engine.selectReference(null)">
            Listo
          </button>
        </div>
      }

      @if (quickPopover(); as qp) {
        <app-quick-popover
          [x]="qp.x"
          [y]="qp.y"
          (dismiss)="quickPopover.set(null)"
        />
      }

      <div #brushCursor class="brush-cursor" aria-hidden="true"></div>

      @if (!engine.ready() && !engine.error()) {
        <div class="overlay-msg">Inicializando núcleo Sketyr WASM…</div>
      } @else if (engine.error()) {
        <div class="overlay-msg error">
          <strong>Error al iniciar Sketyr WASM</strong>
          <span>{{ engine.error() }}</span>
        </div>
      } @else if (webglError()) {
        <div class="overlay-msg error">
          <strong>WebGL2 no disponible</strong>
          <span>{{ webglError() }}</span>
        </div>
      }
    </div>
  `,
  styles: `
    :host {
      display: flex;
      flex: 1;
      min-width: 0;
      min-height: 0;
      width: 100%;
      height: 100%;
    }

    .viewport {
      position: relative;
      flex: 1;
      min-width: 0;
      min-height: 0;
      width: 100%;
      height: 100%;
      overflow: hidden;
      background: var(--bg-app);
      cursor: crosshair;
      touch-action: none;
    }

    .viewport.drawing-tool {
      cursor: none;
    }

    .viewport.lasso-tool,
    .viewport.placing-axis {
      cursor: crosshair;
    }

    .viewport.pan-tool {
      cursor: grab;
    }

    .viewport.panning {
      cursor: grabbing;
    }

    .viewport.rotate-mode,
    .viewport.rotating {
      cursor: alias;
    }

    .viewport.drop-active {
      outline: 2px dashed var(--accent);
      outline-offset: -4px;
    }

    .gl-canvas {
      position: absolute;
      inset: 0;
      display: block;
      width: 100%;
      height: 100%;
    }

    .canvas-overlay {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      pointer-events: none;
      overflow: visible;
    }

    .overlay-handle {
      pointer-events: all;
    }

    .sym-line {
      stroke: rgba(56, 189, 248, 0.85);
      stroke-width: 1.5;
      stroke-dasharray: 6 4;
    }

    .sym-preview-line {
      stroke: rgba(56, 189, 248, 0.95);
      stroke-width: 2;
      stroke-dasharray: 4 3;
    }

    .sym-origin {
      fill: #0d1017;
      stroke: #38bdf8;
      stroke-width: 2;
      cursor: move;
    }

    .sym-rot {
      fill: #38bdf8;
      stroke: #0d1017;
      stroke-width: 1.5;
      cursor: grab;
    }

    .guide-line {
      stroke: rgba(245, 158, 11, 0.55);
      stroke-width: 1;
      stroke-dasharray: 5 5;
    }

    .guide-pill {
      cursor: ns-resize;
    }

    .guide-pill rect {
      fill: rgba(19, 23, 34, 0.86);
      stroke: rgba(245, 158, 11, 0.65);
      stroke-width: 1;
    }

    .guide-pill text {
      fill: #fde68a;
      font-size: 10px;
      font-family: var(--font-sans);
      pointer-events: none;
    }

    .ruler-spine {
      stroke: rgba(245, 158, 11, 0.82);
      stroke-width: 1.5;
    }

    .ruler-tick {
      stroke: rgba(245, 158, 11, 0.48);
      stroke-width: 1;
      stroke-dasharray: 3 3;
    }

    .ruler-num {
      fill: rgba(245, 158, 11, 0.92);
      font-size: 10px;
      font-family: var(--font-mono);
    }

    .ruler-handle {
      fill: #f59e0b;
      stroke: #0d1017;
      stroke-width: 1.5;
      cursor: move;
    }

    .ruler-cap {
      fill: #0d1017;
      stroke: #f59e0b;
      stroke-width: 2;
      cursor: ns-resize;
    }

    .lasso-poly {
      fill: rgba(56, 189, 248, 0.16);
      stroke: #38bdf8;
      stroke-width: 1.5;
      stroke-dasharray: 4 3;
    }

    .lasso-poly.subtract {
      fill: rgba(239, 68, 68, 0.18);
      stroke: #ef4444;
    }

    .lasso-poly.transform {
      fill: rgba(245, 158, 11, 0.12);
      stroke: #f59e0b;
    }

    .lasso-poly.mirrored {
      opacity: 0.65;
    }

    .gizmo-box {
      fill: rgba(56, 189, 248, 0.05);
      stroke: #38bdf8;
      stroke-width: 1.5;
      cursor: move;
    }

    .gizmo-stem {
      stroke: #38bdf8;
      stroke-width: 1.5;
    }

    .gizmo-rot {
      fill: #38bdf8;
      stroke: #0d1017;
      stroke-width: 1.5;
      cursor: grab;
    }

    .gizmo-corner {
      fill: #e6edf3;
      stroke: #0d1017;
      stroke-width: 1.5;
      cursor: nwse-resize;
    }

    .ref-box {
      fill: rgba(245, 158, 11, 0.04);
      stroke: #f59e0b;
      stroke-width: 1.5;
      stroke-dasharray: 5 3;
      cursor: move;
    }

    .ref-stem {
      stroke: #f59e0b;
      stroke-width: 1.5;
    }

    .ref-rot {
      fill: #f59e0b;
      stroke: #0d1017;
      stroke-width: 1.5;
      cursor: grab;
    }

    .ref-banner-name {
      max-width: 140px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      color: #fde68a;
      font-weight: 500;
    }

    .export-frame-box {
      fill: rgba(16, 185, 129, 0.04);
      stroke: rgba(16, 185, 129, 0.72);
      stroke-width: 1.5;
      stroke-dasharray: 7 4;
    }

    .export-frame-group.selected .export-frame-box {
      stroke: #34d399;
      stroke-width: 2;
    }

    .export-frame-pill {
      cursor: move;
    }

    .export-frame-pill rect {
      fill: rgba(6, 78, 59, 0.9);
      stroke: rgba(52, 211, 153, 0.7);
      stroke-width: 1;
    }

    .export-frame-pill text {
      fill: #d1fae5;
      font-size: 9.5px;
      font-family: var(--font-mono);
      pointer-events: none;
    }

    .export-frame-resize {
      fill: #34d399;
      stroke: #0d1017;
      stroke-width: 1.5;
      cursor: nwse-resize;
    }

    .floating-banner {
      position: absolute;
      top: 12px;
      left: 50%;
      transform: translateX(-50%);
      display: inline-flex;
      align-items: center;
      gap: 8px;
      padding: 6px 10px;
      border-radius: var(--radius-md);
      background: rgba(19, 23, 34, 0.92);
      border: 1px solid var(--border-strong);
      color: var(--text-primary);
      font-size: 11px;
      backdrop-filter: blur(8px);
      z-index: 15;
    }

    .banner-btn {
      height: 24px;
      padding: 0 9px;
      border-radius: var(--radius-sm);
      border: 1px solid var(--border-strong);
      background: var(--bg-surface);
      color: var(--text-primary);
      font-size: 11px;
      display: inline-flex;
      align-items: center;
      gap: 4px;
    }

    .banner-btn:hover {
      border-color: var(--accent-border);
    }

    .banner-btn.primary {
      background: var(--accent);
      border-color: var(--accent);
      color: var(--accent-text);
      font-weight: 600;
    }

    .brush-cursor {
      position: fixed;
      top: 0;
      left: 0;
      width: 16px;
      height: 16px;
      border-radius: 50%;
      border: 1.5px solid rgba(255, 255, 255, 0.85);
      box-shadow: 0 0 0 1px rgba(13, 16, 23, 0.72);
      pointer-events: none;
      opacity: 0;
      transform: translate3d(-9999px, -9999px, 0);
      will-change: transform;
      z-index: 20;
    }

    .brush-cursor.eraser {
      border-color: rgba(245, 158, 11, 0.92);
      border-style: dashed;
    }

    .overlay-msg {
      position: absolute;
      inset: 0;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 6px;
      background: rgba(13, 16, 23, 0.85);
      color: var(--text-primary);
      font-size: 13px;
      pointer-events: none;
    }

    .overlay-msg.error {
      color: #fecaca;
    }

    kbd {
      display: inline-block;
      padding: 0 3px;
      border-radius: 2px;
      background: rgba(13, 16, 23, 0.45);
      border: 1px solid rgba(255, 255, 255, 0.25);
      font-family: var(--font-mono);
      font-size: 9px;
    }
  `,
})
export class ViewportComponent implements AfterViewInit, OnDestroy {
  readonly engine = inject(WasmEngineService);

  readonly showTileGrid = input(false);
  readonly cursorMoved = output<CursorWorldInfo>();

  private readonly canvasRef = viewChild.required<ElementRef<HTMLCanvasElement>>('glCanvas');
  private readonly cursorRef = viewChild.required<ElementRef<HTMLDivElement>>('brushCursor');
  private renderer: WebGL2CanvasRenderer | null = null;

  readonly isPanning = signal(false);
  readonly isRotating = signal(false);
  readonly rotateKeyHeld = signal(false);
  readonly spaceHeld = signal(false);
  readonly webglError = signal<string | null>(null);
  readonly viewportSize = signal({ w: 1280, h: 720 });
  readonly twoPointStart = signal<{ x: number; y: number } | null>(null);
  readonly twoPointHover = signal<{ x: number; y: number } | null>(null);
  readonly dropActive = signal(false);
  readonly quickPopover = signal<{ x: number; y: number } | null>(null);
  private readonly lassoPreview = signal<LassoPreviewState | null>(null);

  private activePointerId: number | null = null;
  private isDrawing = false;
  private overlayDrag: OverlayDragMode = null;
  private dragGuideId = '';
  private dragRuler: HeadRuler | null = null;
  private dragRef: ReferenceImageState | null = null;
  private dragFrame: ExportFrameState | null = null;
  private dragStartWorld = { x: 0, y: 0 };
  private dragStartTransform: TransformParams | null = null;
  private dragStartDist = 1;
  private dragStartAngle = 0;

  private lastX = 0;
  private lastY = 0;
  private lastClientX = -9999;
  private lastClientY = -9999;
  private rawRotationAccum = 0;
  private pointerInside = false;

  private readonly tileProvider: TileProvider = {
    drainDirtyTiles: () => this.engine.drainDirtyTiles(),
    getAllocatedVisibleTiles: (layerIdx, range) =>
      this.engine.getAllocatedVisibleTiles(layerIdx, range),
    getTilePixelsView: (layerIdx, tx, ty) => this.engine.getTilePixelsView(layerIdx, tx, ty),
    getTilePixelsViewByUid: (layerUid, tx, ty) =>
      this.engine.getTilePixelsViewByUid(layerUid, tx, ty),
    tileRange: { minTx: -1, maxTx: 1, minTy: -1, maxTy: 1 },
    layerCount: 1,
    layers: [],
    activeLayerIndex: 0,
    floatingSelection: null,
    floatingRevision: 0,
    getFloatingSelectionPixelsView: () => this.engine.getFloatingSelectionPixelsView(),
    references: { visible: true, aboveLayers: true, items: [] },
    referenceBitmaps: new Map(),
  };

  readonly exportFrameViews = computed(() => {
    const frames = this.engine.exportFrames();
    if (frames.length === 0) return [];
    const cam = this.engine.camera();
    const { w, h } = this.viewportSize();
    return frames.map((f) => {
      const c0 = worldToScreen(f.x, f.y, cam, w, h);
      const c1 = worldToScreen(f.x + f.width, f.y, cam, w, h);
      const c2 = worldToScreen(f.x + f.width, f.y + f.height, cam, w, h);
      const c3 = worldToScreen(f.x, f.y + f.height, cam, w, h);
      return {
        id: f.id,
        frame: f,
        label: `${f.name} · ${f.width}×${f.height}`.slice(0, 22),
        poly: [c0, c1, c2, c3].map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' '),
        labelPos: c0,
        resizePos: c2,
      };
    });
  });

  readonly selectedRef = computed(() => {
    const id = this.engine.selectedReferenceId();
    const refs = this.engine.references();
    if (!id || !refs.visible) return null;
    return refs.items.find((r) => r.id === id && r.visible) ?? null;
  });

  readonly referenceGizmo = computed(() => {
    const ref = this.selectedRef();
    if (!ref || ref.locked) return null;
    const cam = this.engine.camera();
    const { w, h } = this.viewportSize();
    const hw = ref.width * 0.5 * ref.scale;
    const hh = ref.height * 0.5 * ref.scale;
    const sr = Math.sin(ref.rotationRad);
    const cr = Math.cos(ref.rotationRad);
    const fx = ref.flipX ? -1 : 1;
    const xf = (lx: number, ly: number) => {
      const sx = lx * fx;
      const rx = sx * cr - ly * sr;
      const ry = sx * sr + ly * cr;
      return worldToScreen(ref.x + rx, ref.y + ry, cam, w, h);
    };
    const corners = [xf(-hw, -hh), xf(hw, -hh), xf(hw, hh), xf(-hw, hh)];
    const topMid = {
      x: (corners[0].x + corners[1].x) * 0.5,
      y: (corners[0].y + corners[1].y) * 0.5,
    };
    const center = {
      x: (corners[0].x + corners[2].x) * 0.5,
      y: (corners[0].y + corners[2].y) * 0.5,
    };
    const vx = topMid.x - center.x;
    const vy = topMid.y - center.y;
    const len = Math.max(1, Math.hypot(vx, vy));
    return {
      ref,
      corners,
      poly: corners.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' '),
      topMid,
      rotHandle: {
        x: topMid.x + (vx / len) * 28,
        y: topMid.y + (vy / len) * 28,
      },
    };
  });

  readonly symmetryLines = computed(() => {
    const sym = this.engine.symmetry();
    if (!sym.enabled) return [];
    const cam = this.engine.camera();
    const { w, h } = this.viewportSize();
    const span = (Math.hypot(w, h) / Math.max(cam.zoom, 0.05)) * 1.25;

    if (sym.mode === 'linear') {
      const dx = Math.cos(sym.angleRad) * span;
      const dy = Math.sin(sym.angleRad) * span;
      const a = worldToScreen(sym.originX - dx, sym.originY - dy, cam, w, h);
      const b = worldToScreen(sym.originX + dx, sym.originY + dy, cam, w, h);
      return [{ x1: a.x, y1: a.y, x2: b.x, y2: b.y }];
    }

    const lines: Array<{ x1: number; y1: number; x2: number; y2: number }> = [];
    const count = Math.max(2, Math.min(16, sym.radialSegments));
    const origin = worldToScreen(sym.originX, sym.originY, cam, w, h);
    for (let k = 0; k < count; k++) {
      const angle = sym.angleRad + (Math.PI * 2 * k) / count;
      const end = worldToScreen(
        sym.originX + Math.cos(angle) * span,
        sym.originY + Math.sin(angle) * span,
        cam,
        w,
        h,
      );
      lines.push({ x1: origin.x, y1: origin.y, x2: end.x, y2: end.y });
    }
    return lines;
  });

  readonly symmetryHandles = computed(() => {
    const sym = this.engine.symmetry();
    if (!sym.enabled) return null;
    const cam = this.engine.camera();
    const { w, h } = this.viewportSize();
    const origin = worldToScreen(sym.originX, sym.originY, cam, w, h);
    const armWorld = 110 / Math.max(cam.zoom, 0.05);
    const dx = Math.cos(sym.angleRad) * armWorld;
    const dy = Math.sin(sym.angleRad) * armWorld;
    return {
      origin,
      rotA: worldToScreen(sym.originX + dx, sym.originY + dy, cam, w, h),
      rotB: worldToScreen(sym.originX - dx, sym.originY - dy, cam, w, h),
    };
  });

  readonly twoPointPreview = computed(() => {
    const aW = this.twoPointStart();
    const bW = this.twoPointHover();
    if (!this.engine.placingSymmetryAxis() || !aW || !bW) return null;
    const cam = this.engine.camera();
    const { w, h } = this.viewportSize();
    return {
      a: worldToScreen(aW.x, aW.y, cam, w, h),
      b: worldToScreen(bW.x, bW.y, cam, w, h),
    };
  });

  readonly horizontalGuideViews = computed(() => {
    const guides = this.engine.guides();
    if (!guides.visible || guides.horizontalLines.length === 0) return [];
    const cam = this.engine.camera();
    const { w, h } = this.viewportSize();
    const halfWorld = Math.hypot(w, h) / Math.max(cam.zoom, 0.05);
    return guides.horizontalLines.map((g) => {
      const a = worldToScreen(cam.panX - halfWorld, g.y, cam, w, h);
      const b = worldToScreen(cam.panX + halfWorld, g.y, cam, w, h);
      const anchor = worldToScreen(cam.panX, g.y, cam, w, h);
      return {
        id: g.id,
        label: g.label,
        x1: a.x,
        y1: a.y,
        x2: b.x,
        y2: b.y,
        labelX: 12,
        labelY: Math.max(12, Math.min(h - 12, anchor.y)),
      };
    });
  });

  readonly headRulerViews = computed(() => {
    const guides = this.engine.guides();
    if (!guides.visible || guides.headRulers.length === 0) return [];
    const cam = this.engine.camera();
    const { w, h } = this.viewportSize();
    return guides.headRulers.map((r) => {
      const top = worldToScreen(r.x, r.topY, cam, w, h);
      const bottom = worldToScreen(r.x, r.bottomY, cam, w, h);
      const mid = worldToScreen(r.x, (r.topY + r.bottomY) * 0.5, cam, w, h);
      const step = (r.bottomY - r.topY) / Math.max(1, r.heads);
      const ticks = [];
      for (let i = 0; i <= r.heads; i++) {
        const wy = r.topY + step * i;
        const p1 = worldToScreen(r.x - 16, wy, cam, w, h);
        const p2 = worldToScreen(r.x + 120, wy, cam, w, h);
        const labelPt = worldToScreen(r.x - 28, wy + step * 0.5, cam, w, h);
        ticks.push({
          index: i,
          x1: p1.x,
          y1: p1.y,
          x2: p2.x,
          y2: p2.y,
          label: i < r.heads ? String(i + 1) : '',
          labelX: labelPt.x,
          labelY: labelPt.y + 3,
        });
      }
      return { id: r.id, ruler: r, top, bottom, mid, ticks };
    });
  });

  readonly lassoPreviewSvg = computed(() => {
    const preview = this.lassoPreview();
    if (!preview || preview.worldPoints.length < 4) return null;
    const cam = this.engine.camera();
    const sym = this.engine.symmetry();
    const { w, h } = this.viewportSize();
    const pts: string[] = [];
    const mirrorPts: string[] = [];
    const doMirror = !preview.isTransform && sym.enabled && sym.mode === 'linear';
    for (let i = 0; i + 1 < preview.worldPoints.length; i += 2) {
      const wx = preview.worldPoints[i];
      const wy = preview.worldPoints[i + 1];
      const s = worldToScreen(wx, wy, cam, w, h);
      pts.push(`${s.x.toFixed(1)},${s.y.toFixed(1)}`);
      if (doMirror) {
        const m = mirrorPointLinear(wx, wy, sym);
        const ms = worldToScreen(m.x, m.y, cam, w, h);
        mirrorPts.push(`${ms.x.toFixed(1)},${ms.y.toFixed(1)}`);
      }
    }
    return {
      primary: pts.join(' '),
      mirrored: doMirror ? mirrorPts.join(' ') : null,
      subtract: preview.subtract,
      isTransform: preview.isTransform,
    };
  });

  readonly transformGizmo = computed(() => {
    const sel = this.engine.floatingSelection();
    if (!sel) return null;
    const cam = this.engine.camera();
    const { w, h } = this.viewportSize();
    const x0 = sel.originX;
    const y0 = sel.originY;
    const x1 = x0 + sel.width;
    const y1 = y0 + sel.height;
    const rawCorners = [
      transformSelectionPoint(x0, y0, sel),
      transformSelectionPoint(x1, y0, sel),
      transformSelectionPoint(x1, y1, sel),
      transformSelectionPoint(x0, y1, sel),
    ];
    const corners = rawCorners.map((p) => worldToScreen(p.x, p.y, cam, w, h));
    const topMid = {
      x: (corners[0].x + corners[1].x) * 0.5,
      y: (corners[0].y + corners[1].y) * 0.5,
    };
    const center = {
      x: (corners[0].x + corners[2].x) * 0.5,
      y: (corners[0].y + corners[2].y) * 0.5,
    };
    const vx = topMid.x - center.x;
    const vy = topMid.y - center.y;
    const len = Math.max(1, Math.hypot(vx, vy));
    const rotHandle = {
      x: topMid.x + (vx / len) * 28,
      y: topMid.y + (vy / len) * 28,
    };
    return {
      corners,
      poly: corners.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' '),
      topMid,
      rotHandle,
    };
  });

  private readonly onKeyDown = (event: KeyboardEvent): void => {
    if (document.querySelector('dialog[open]')) {
      return;
    }
    const target = event.target;
    if (
      target instanceof HTMLInputElement ||
      target instanceof HTMLTextAreaElement ||
      target instanceof HTMLSelectElement
    ) {
      return;
    }

    const mod = event.ctrlKey || event.metaKey;
    if (mod && event.key.toLowerCase() === 'z') {
      event.preventDefault();
      if (event.shiftKey) {
        this.engine.redo();
      } else {
        this.engine.undo();
      }
      return;
    }
    if (mod && event.key.toLowerCase() === 'y') {
      event.preventDefault();
      this.engine.redo();
      return;
    }

    if (event.key === 'Enter' && this.engine.floatingSelection()) {
      event.preventDefault();
      this.engine.commitTransform();
      return;
    }
    if (event.key === 'Escape') {
      if (this.quickPopover()) {
        event.preventDefault();
        this.quickPopover.set(null);
        return;
      }
      if (this.engine.floatingSelection()) {
        event.preventDefault();
        this.engine.cancelTransform();
        return;
      }
      if (this.engine.placingSymmetryAxis()) {
        event.preventDefault();
        this.cancelTwoPoint();
        return;
      }
      if (this.engine.selectedReferenceId()) {
        event.preventDefault();
        this.engine.selectReference(null);
        return;
      }
    }

    if (event.code === 'Space') {
      this.spaceHeld.set(true);
      this.updateBrushCursor();
      event.preventDefault();
    } else if (event.key === 'r' || event.key === 'R') {
      this.rotateKeyHeld.set(true);
      this.updateBrushCursor();
    } else if (event.key === 'b' || event.key === 'B') {
      this.engine.setActiveTool('brush');
      this.updateBrushCursor();
    } else if (event.key === 'e' || event.key === 'E') {
      this.engine.setActiveTool('eraser');
      this.updateBrushCursor();
    } else if (event.key === 'l' || event.key === 'L') {
      this.engine.setActiveTool('lasso_fill');
      this.updateBrushCursor();
    } else if (event.key === 't' || event.key === 'T') {
      this.engine.setActiveTool('transform');
      this.updateBrushCursor();
    } else if (event.key === 'h' || event.key === 'H') {
      this.engine.setActiveTool('pan');
      this.updateBrushCursor();
    } else if (event.key === 's' || event.key === 'S') {
      if (event.shiftKey) {
        this.twoPointStart.set(null);
        this.engine.startPlacingSymmetryAxis();
      } else {
        this.engine.toggleSymmetry();
      }
    } else if (event.key === 'v' || event.key === 'V') {
      this.engine.toggleSilhouetteTest();
    } else if (event.key === '[') {
      this.engine.adjustBrushSize(0.85);
      this.updateBrushCursor();
    } else if (event.key === ']') {
      this.engine.adjustBrushSize(1.18);
      this.updateBrushCursor();
    } else if (event.key === 'f' || event.key === 'F') {
      this.engine.toggleFlipX();
    } else if (event.key === 'g' || event.key === 'G') {
      this.engine.toggleGrid();
    } else if (event.key === '0') {
      this.engine.resetView();
    }
  };

  private readonly onKeyUp = (event: KeyboardEvent): void => {
    if (event.code === 'Space') {
      this.spaceHeld.set(false);
      this.updateBrushCursor();
    } else if (event.key === 'r' || event.key === 'R') {
      this.rotateKeyHeld.set(false);
      this.updateBrushCursor();
    }
  };

  private readonly onWindowBlur = (): void => {
    if (this.isDrawing) {
      this.engine.endStroke();
      this.isDrawing = false;
    }
    this.overlayDrag = null;
    this.lassoPreview.set(null);
    this.spaceHeld.set(false);
    this.rotateKeyHeld.set(false);
    this.isPanning.set(false);
    this.isRotating.set(false);
    this.activePointerId = null;
    this.hideBrushCursor();
  };

  constructor() {
    effect(() => {
      // Track reactive inputs and engine render signal.
      this.engine.renderVersion();
      this.engine.tileRange();
      this.engine.layers();
      this.engine.activeLayerIndex();
      this.engine.references();
      this.engine.silhouetteTest();
      this.engine.floatingSelection();
      this.engine.floatingRevision();
      this.engine.activePreset();
      this.engine.activeTool();
      this.scheduleRender();
      this.updateBrushCursor();
    });
  }

  isPanTool(): boolean {
    return this.engine.activeTool() === 'pan';
  }

  isLassoTool(): boolean {
    const t = this.engine.activeTool();
    return t === 'lasso_fill' || t === 'transform';
  }

  isDrawingTool(): boolean {
    const t = this.engine.activeTool();
    return (
      (t === 'brush' || t === 'eraser') &&
      !this.engine.placingSymmetryAxis() &&
      !this.spaceHeld() &&
      !this.rotateKeyHeld()
    );
  }

  ngAfterViewInit(): void {
    const canvas = this.canvasRef().nativeElement;
    this.renderer = new WebGL2CanvasRenderer(canvas, (w, h) => {
      this.viewportSize.set({ w, h });
      this.engine.setViewportSize(w, h);
    });
    if (!this.renderer.initialized) {
      this.webglError.set('No se pudo crear el contexto WebGL2 en este navegador/GPU.');
    }

    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onWindowBlur);

    this.scheduleRender();
  }

  ngOnDestroy(): void {
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onWindowBlur);
    this.renderer?.dispose();
    this.renderer = null;
  }

  cancelTwoPoint(): void {
    this.twoPointStart.set(null);
    this.twoPointHover.set(null);
    this.engine.cancelPlacingSymmetryAxis();
  }

  startSymmetryDrag(mode: 'sym-origin' | 'sym-rotate', event: PointerEvent): void {
    event.stopPropagation();
    event.preventDefault();
    this.captureOverlayPointer(event);
    this.overlayDrag = mode;
    this.hideBrushCursor();
  }

  startHorizontalGuideDrag(id: string, event: PointerEvent): void {
    event.stopPropagation();
    event.preventDefault();
    this.captureOverlayPointer(event);
    this.overlayDrag = 'guide-h';
    this.dragGuideId = id;
    this.hideBrushCursor();
  }

  startRulerDrag(
    ruler: HeadRuler,
    mode: 'ruler-move' | 'ruler-top' | 'ruler-bottom',
    event: PointerEvent,
  ): void {
    event.stopPropagation();
    event.preventDefault();
    this.captureOverlayPointer(event);
    this.overlayDrag = mode;
    this.dragRuler = { ...ruler };
    this.dragStartWorld = this.clientToWorld(event.clientX, event.clientY);
    this.hideBrushCursor();
  }

  startTransformDrag(
    mode: 'transform-move' | 'transform-scale' | 'transform-rotate',
    event: PointerEvent,
  ): void {
    const sel = this.engine.floatingSelection();
    if (!sel) return;
    event.stopPropagation();
    event.preventDefault();
    this.captureOverlayPointer(event);
    this.overlayDrag = mode;
    const w = this.clientToWorld(event.clientX, event.clientY);
    this.dragStartWorld = w;
    this.dragStartTransform = { ...sel.transform };
    const cx = sel.pivotX + sel.transform.tx;
    const cy = sel.pivotY + sel.transform.ty;
    this.dragStartDist = Math.max(8, Math.hypot(w.x - cx, w.y - cy));
    this.dragStartAngle = Math.atan2(w.y - cy, w.x - cx);
    this.hideBrushCursor();
  }

  startFrameDrag(
    frame: ExportFrameState,
    mode: 'frame-move' | 'frame-resize',
    event: PointerEvent,
  ): void {
    event.stopPropagation();
    event.preventDefault();
    this.captureOverlayPointer(event);
    this.engine.selectExportFrame(frame.id);
    this.overlayDrag = mode;
    this.dragFrame = { ...frame };
    this.dragStartWorld = this.clientToWorld(event.clientX, event.clientY);
    this.hideBrushCursor();
  }

  startRefDrag(
    ref: ReferenceImageState,
    mode: 'ref-move' | 'ref-scale' | 'ref-rotate',
    event: PointerEvent,
  ): void {
    event.stopPropagation();
    event.preventDefault();
    this.captureOverlayPointer(event);
    this.overlayDrag = mode;
    this.dragRef = { ...ref };
    const w = this.clientToWorld(event.clientX, event.clientY);
    this.dragStartWorld = w;
    this.dragStartDist = Math.max(8, Math.hypot(w.x - ref.x, w.y - ref.y));
    this.dragStartAngle = Math.atan2(w.y - ref.y, w.x - ref.x);
    this.hideBrushCursor();
  }

  onContextMenu(event: MouseEvent): void {
    event.preventDefault();
    this.hideBrushCursor();
    this.quickPopover.set({ x: event.clientX, y: event.clientY });
  }

  onDragOver(event: DragEvent): void {
    if (event.dataTransfer?.types.includes('Files')) {
      event.preventDefault();
      this.dropActive.set(true);
    }
  }

  onDragLeave(): void {
    this.dropActive.set(false);
  }

  async onDrop(event: DragEvent): Promise<void> {
    event.preventDefault();
    this.dropActive.set(false);
    const files = event.dataTransfer?.files;
    if (!files || files.length === 0) return;
    const w = this.clientToWorld(event.clientX, event.clientY);
    await this.engine.importReferenceFiles(files, w);
  }

  onPointerDown(event: PointerEvent): void {
    const el = event.currentTarget as HTMLElement;
    el.setPointerCapture?.(event.pointerId);
    const rect = el.getBoundingClientRect();
    this.activePointerId = event.pointerId;
    this.lastX = event.clientX;
    this.lastY = event.clientY;
    this.lastClientX = event.clientX;
    this.lastClientY = event.clientY;
    this.pointerInside = true;

    // 2-point symmetry axis placement mode
    if (this.engine.placingSymmetryAxis() && event.button === 0) {
      const w = this.engine.screenToWorld(event.clientX - rect.left, event.clientY - rect.top);
      const start = this.twoPointStart();
      if (!start) {
        this.twoPointStart.set(w);
        this.twoPointHover.set(w);
      } else {
        this.engine.setSymmetryFromTwoPoints(start.x, start.y, w.x, w.y, event.shiftKey);
        this.twoPointStart.set(null);
        this.twoPointHover.set(null);
      }
      return;
    }

    const shouldRotate =
      this.rotateKeyHeld() || (this.spaceHeld() && event.shiftKey && event.button === 0);
    const shouldPan =
      event.button === 1 || this.spaceHeld() || (this.isPanTool() && event.button !== 5);

    if (shouldRotate) {
      this.isRotating.set(true);
      this.rawRotationAccum = this.engine.camera().rotationRad;
      this.hideBrushCursor();
      return;
    }

    if (shouldPan) {
      this.isPanning.set(true);
      this.hideBrushCursor();
      return;
    }

    if (event.button === 0 && this.isLassoTool()) {
      const w = this.engine.screenToWorld(event.clientX - rect.left, event.clientY - rect.top);
      const isTransform = this.engine.activeTool() === 'transform';
      if (isTransform && this.engine.floatingSelection()) {
        // Clicking outside active transform gizmo commits it before starting a new lasso.
        this.engine.commitTransform();
      }
      this.lassoPreview.set({
        worldPoints: [w.x, w.y],
        subtract: !isTransform && event.altKey,
        isTransform,
      });
      this.hideBrushCursor();
      return;
    }

    // Draw stroke with primary pointer button or graphics tablet eraser end.
    if (event.button === 0 || event.button === 5) {
      const samples = extractPointerSamples(event, rect);
      const first = samples[0];
      const world = this.engine.screenToWorld(first.screenX, first.screenY);
      const started = this.engine.beginStroke(
        world.x,
        world.y,
        first.pressure,
        first.tiltX,
        first.tiltY,
        first.timestampMs,
        first.pointerKind,
        first.isBarrelEraser,
      );
      if (started) {
        this.isDrawing = true;
        for (let i = 1; i < samples.length; i++) {
          const s = samples[i];
          const w = this.engine.screenToWorld(s.screenX, s.screenY);
          this.engine.pushStrokePoint(
            w.x,
            w.y,
            s.pressure,
            s.tiltX,
            s.tiltY,
            s.timestampMs,
            s.pointerKind,
          );
        }
        this.scheduleRender();
      }
      this.updateBrushCursor();
    }
  }

  onPointerMove(event: PointerEvent): void {
    const el = event.currentTarget as HTMLElement;
    const rect = el.getBoundingClientRect();
    const sx = event.clientX - rect.left;
    const sy = event.clientY - rect.top;
    this.lastClientX = event.clientX;
    this.lastClientY = event.clientY;
    this.pointerInside = true;

    if (this.engine.placingSymmetryAxis() && this.twoPointStart()) {
      this.twoPointHover.set(this.engine.screenToWorld(sx, sy));
    }

    if (this.activePointerId === event.pointerId) {
      if (this.overlayDrag) {
        const w = this.engine.screenToWorld(sx, sy);
        this.handleOverlayDragMove(w, event.shiftKey);
        return;
      }

      const activeLasso = this.lassoPreview();
      if (activeLasso) {
        const w = this.engine.screenToWorld(sx, sy);
        const pts = activeLasso.worldPoints;
        const lastX = pts[pts.length - 2];
        const lastY = pts[pts.length - 1];
        if (Math.hypot(w.x - lastX, w.y - lastY) >= 2.5) {
          this.lassoPreview.set({
            ...activeLasso,
            worldPoints: [...pts, w.x, w.y],
          });
        }
        return;
      }

      if (this.isDrawing) {
        // Hot path: push coalesced samples and schedule WebGL2 render directly
        // without mutating Angular signals.
        const samples = extractPointerSamples(event, rect);
        for (const s of samples) {
          const w = this.engine.screenToWorld(s.screenX, s.screenY);
          this.engine.pushStrokePoint(
            w.x,
            w.y,
            s.pressure,
            s.tiltX,
            s.tiltY,
            s.timestampMs,
            s.pointerKind,
          );
        }
        this.scheduleRender();
        this.updateBrushCursor();
        return;
      }

      const dx = event.clientX - this.lastX;
      const dy = event.clientY - this.lastY;
      this.lastX = event.clientX;
      this.lastY = event.clientY;

      if (this.isRotating()) {
        const deltaRad = dx * 0.008;
        this.rawRotationAccum += deltaRad;
        if (event.shiftKey) {
          this.engine.setRotationSnapped(this.rawRotationAccum, Math.PI / 12); // 15° snap
        } else {
          this.engine.rotateBy(deltaRad);
        }
      } else if (this.isPanning()) {
        this.engine.pan(dx, dy);
      }
    }

    this.updateBrushCursor();

    const world = this.engine.screenToWorld(sx, sy);
    const tileSize = this.engine.stats().tileSize;
    this.cursorMoved.emit({
      worldX: world.x,
      worldY: world.y,
      tileX: Math.floor(world.x / tileSize),
      tileY: Math.floor(world.y / tileSize),
    });
  }

  onPointerUp(event: PointerEvent): void {
    if (this.activePointerId !== event.pointerId) return;

    if (this.overlayDrag) {
      this.overlayDrag = null;
      this.dragRuler = null;
      this.dragRef = null;
      this.dragFrame = null;
      this.dragStartTransform = null;
      this.activePointerId = null;
      this.updateBrushCursor();
      return;
    }

    const activeLasso = this.lassoPreview();
    if (activeLasso) {
      this.lassoPreview.set(null);
      if (activeLasso.worldPoints.length >= 6) {
        if (activeLasso.isTransform) {
          this.engine.beginTransformSelection(activeLasso.worldPoints);
        } else {
          this.engine.applyLassoFill(activeLasso.worldPoints, activeLasso.subtract);
        }
      }
      this.activePointerId = null;
      return;
    }

    if (this.isDrawing) {
      this.engine.endStroke();
      this.isDrawing = false;
    }
    this.activePointerId = null;
    this.isPanning.set(false);
    this.isRotating.set(false);
    this.updateBrushCursor();
  }

  onPointerLeave(): void {
    this.pointerInside = false;
    this.hideBrushCursor();
  }

  onWheel(event: WheelEvent): void {
    event.preventDefault();
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
    const sx = event.clientX - rect.left;
    const sy = event.clientY - rect.top;
    const factor = Math.pow(1.0018, -event.deltaY);
    this.engine.zoomAt(factor, sx, sy);
    this.updateBrushCursor();
  }

  private captureOverlayPointer(event: PointerEvent): void {
    const viewport = this.canvasRef().nativeElement.parentElement;
    viewport?.setPointerCapture?.(event.pointerId);
    this.activePointerId = event.pointerId;
  }

  private clientToWorld(clientX: number, clientY: number): { x: number; y: number } {
    const rect = this.canvasRef().nativeElement.getBoundingClientRect();
    return this.engine.screenToWorld(clientX - rect.left, clientY - rect.top);
  }

  private handleOverlayDragMove(w: { x: number; y: number }, shiftKey: boolean): void {
    switch (this.overlayDrag) {
      case 'sym-origin':
        this.engine.setSymmetryOrigin(w.x, w.y);
        break;
      case 'sym-rotate': {
        const sym = this.engine.symmetry();
        const angle = Math.atan2(w.y - sym.originY, w.x - sym.originX);
        if (shiftKey) {
          this.engine.setSymmetryAngleSnapped(angle, Math.PI / 4);
        } else {
          this.engine.setSymmetryAngle(angle);
        }
        break;
      }
      case 'guide-h':
        this.engine.moveHorizontalGuide(this.dragGuideId, w.y);
        break;
      case 'ruler-move':
        if (this.dragRuler) {
          const dx = w.x - this.dragStartWorld.x;
          const dy = w.y - this.dragStartWorld.y;
          this.engine.updateHeadRuler(
            this.dragRuler.id,
            this.dragRuler.x + dx,
            this.dragRuler.topY + dy,
            this.dragRuler.bottomY + dy,
            this.dragRuler.heads,
          );
        }
        break;
      case 'ruler-top':
        if (this.dragRuler) {
          this.engine.updateHeadRuler(
            this.dragRuler.id,
            this.dragRuler.x,
            Math.min(w.y, this.dragRuler.bottomY - 20),
            this.dragRuler.bottomY,
            this.dragRuler.heads,
          );
        }
        break;
      case 'ruler-bottom':
        if (this.dragRuler) {
          this.engine.updateHeadRuler(
            this.dragRuler.id,
            this.dragRuler.x,
            this.dragRuler.topY,
            Math.max(w.y, this.dragRuler.topY + 20),
            this.dragRuler.heads,
          );
        }
        break;
      case 'transform-move':
        if (this.dragStartTransform) {
          this.engine.updateTransformParams({
            ...this.dragStartTransform,
            tx: this.dragStartTransform.tx + (w.x - this.dragStartWorld.x),
            ty: this.dragStartTransform.ty + (w.y - this.dragStartWorld.y),
          });
        }
        break;
      case 'transform-scale': {
        const sel = this.engine.floatingSelection();
        if (sel && this.dragStartTransform) {
          const cx = sel.pivotX + this.dragStartTransform.tx;
          const cy = sel.pivotY + this.dragStartTransform.ty;
          const ratio = Math.max(0.05, Math.hypot(w.x - cx, w.y - cy) / this.dragStartDist);
          this.engine.updateTransformParams({
            ...this.dragStartTransform,
            scaleX: this.dragStartTransform.scaleX * ratio,
            scaleY: this.dragStartTransform.scaleY * ratio,
          });
        }
        break;
      }
      case 'transform-rotate': {
        const sel = this.engine.floatingSelection();
        if (sel && this.dragStartTransform) {
          const cx = sel.pivotX + this.dragStartTransform.tx;
          const cy = sel.pivotY + this.dragStartTransform.ty;
          const delta = Math.atan2(w.y - cy, w.x - cx) - this.dragStartAngle;
          let rot = this.dragStartTransform.rotationRad + delta;
          if (shiftKey) {
            const snap = Math.PI / 12;
            rot = Math.round(rot / snap) * snap;
          }
          this.engine.updateTransformParams({
            ...this.dragStartTransform,
            rotationRad: rot,
          });
        }
        break;
      }
      case 'ref-move':
        if (this.dragRef) {
          this.engine.updateReferenceTransform(
            this.dragRef.id,
            this.dragRef.x + (w.x - this.dragStartWorld.x),
            this.dragRef.y + (w.y - this.dragStartWorld.y),
            this.dragRef.scale,
            this.dragRef.rotationRad,
            this.dragRef.flipX,
          );
        }
        break;
      case 'ref-scale':
        if (this.dragRef) {
          const ratio = Math.max(
            0.05,
            Math.hypot(w.x - this.dragRef.x, w.y - this.dragRef.y) / this.dragStartDist,
          );
          this.engine.updateReferenceTransform(
            this.dragRef.id,
            this.dragRef.x,
            this.dragRef.y,
            this.dragRef.scale * ratio,
            this.dragRef.rotationRad,
            this.dragRef.flipX,
          );
        }
        break;
      case 'ref-rotate':
        if (this.dragRef) {
          const delta =
            Math.atan2(w.y - this.dragRef.y, w.x - this.dragRef.x) - this.dragStartAngle;
          let rot = this.dragRef.rotationRad + delta;
          if (shiftKey) {
            const snap = Math.PI / 12;
            rot = Math.round(rot / snap) * snap;
          }
          this.engine.updateReferenceTransform(
            this.dragRef.id,
            this.dragRef.x,
            this.dragRef.y,
            this.dragRef.scale,
            rot,
            this.dragRef.flipX,
          );
        }
        break;
      case 'frame-move':
        if (this.dragFrame) {
          this.engine.updateExportFrame(
            this.dragFrame.id,
            this.dragFrame.name,
            Math.round(this.dragFrame.x + (w.x - this.dragStartWorld.x)),
            Math.round(this.dragFrame.y + (w.y - this.dragStartWorld.y)),
            this.dragFrame.width,
            this.dragFrame.height,
          );
        }
        break;
      case 'frame-resize':
        if (this.dragFrame) {
          const nw = Math.max(16, Math.round(this.dragFrame.width + (w.x - this.dragStartWorld.x)));
          const nh = Math.max(
            16,
            Math.round(this.dragFrame.height + (w.y - this.dragStartWorld.y)),
          );
          this.engine.updateExportFrame(
            this.dragFrame.id,
            this.dragFrame.name,
            this.dragFrame.x,
            this.dragFrame.y,
            nw,
            nh,
          );
        }
        break;
    }
  }

  private scheduleRender(): void {
    if (!this.renderer) return;
    this.tileProvider.tileRange = this.engine.tileRange();
    this.tileProvider.layerCount = this.engine.stats().layerCount;
    this.tileProvider.layers = this.engine.layers();
    this.tileProvider.activeLayerIndex = this.engine.activeLayerIndex();
    this.tileProvider.floatingSelection = this.engine.floatingSelection();
    this.tileProvider.floatingRevision = this.engine.floatingRevision();
    this.tileProvider.references = this.engine.references();
    this.tileProvider.referenceBitmaps = this.engine.referenceBitmaps;
    this.renderer.requestRender({
      camera: this.engine.camera(),
      paper: this.engine.paper(),
      showTileGrid: this.showTileGrid(),
      tileSize: this.engine.stats().tileSize,
      silhouetteTest: this.engine.silhouetteTest(),
      tileProvider: this.tileProvider,
    });
  }

  private updateBrushCursor(): void {
    const cursorEl = this.cursorRef()?.nativeElement;
    if (!cursorEl) return;

    const showCursor = this.pointerInside && this.isDrawingTool() && !this.isPanning() && !this.isRotating();

    if (!showCursor) {
      cursorEl.style.opacity = '0';
      return;
    }

    const preset = this.engine.activePreset();
    const zoom = this.engine.camera().zoom;
    const sizePx = Math.max(4, (preset?.stroke.sizePx ?? 8) * zoom);
    const roundness = preset?.tip.roundness ?? 1;
    const angleDeg = ((preset?.tip.angleRad ?? 0) * 180) / Math.PI;
    const h = Math.max(4, sizePx * roundness);

    cursorEl.classList.toggle('eraser', this.engine.activeTool() === 'eraser');
    cursorEl.style.width = `${sizePx}px`;
    cursorEl.style.height = `${h}px`;
    cursorEl.style.opacity = '1';
    cursorEl.style.transform = `translate3d(${this.lastClientX - sizePx * 0.5}px, ${this.lastClientY - h * 0.5}px, 0) rotate(${angleDeg}deg)`;
  }

  private hideBrushCursor(): void {
    const cursorEl = this.cursorRef()?.nativeElement;
    if (cursorEl) {
      cursorEl.style.opacity = '0';
    }
  }
}
