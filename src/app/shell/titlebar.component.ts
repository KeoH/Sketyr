import { Component, inject, input, output, signal } from '@angular/core';
import { ProjectIoService } from '../core/project-io.service';
import { WasmEngineService } from '../core/wasm-engine.service';
import { WindowService } from '../core/window.service';
import { IconComponent } from '../shared/icon.component';

export type InspectorTab = 'brushes' | 'layers' | 'ideation' | 'export' | 'canvas';

type PopoverElement = HTMLElement;

@Component({
  selector: 'app-titlebar',
  imports: [IconComponent],
  template: `
    <header
      class="topbar-shell"
      (mousedown)="onDragMouseDown($event)"
      (dblclick)="onTitlebarDoubleClick($event)"
    >
      <div class="title-bar">
        <button
          type="button"
          class="brand-btn"
          title="Sketyr"
          aria-label="Sketyr"
          (click)="selectInspectorTab.emit('brushes')"
        >
          <img src="icon.svg" alt="Sketyr" width="20" height="20" />
        </button>

        <nav
          class="menubar"
          role="menubar"
          aria-label="Menú principal"
          (keydown)="onMenubarKeydown($event)"
        >
          <!-- Archivo -->
          <button
            id="menu-trigger-file"
            type="button"
            class="menu-trigger"
            role="menuitem"
            aria-haspopup="menu"
            [attr.aria-expanded]="openMenuId() === 'menu-file'"
            popovertarget="menu-file"
            tabindex="0"
            style="anchor-name: --menu-file"
            (pointerenter)="onTriggerHover('menu-file')"
          >
            Archivo
          </button>
          <div
            id="menu-file"
            popover="auto"
            class="app-menu-popover"
            style="position-anchor: --menu-file"
            (toggle)="onPopoverToggle($event, 'menu-file', 'menu-trigger-file')"
          >
            <div
              class="menu-list"
              role="menu"
              aria-labelledby="menu-trigger-file"
              (keydown)="onMenuListKeydown($event, 'menu-file')"
            >
              <button
                type="button"
                class="menu-item"
                role="menuitem"
                (click)="run('menu-file', newProject)"
              >
                <span class="menu-label"><span class="menu-check" aria-hidden="true"></span>Nuevo boceto</span>
                <span class="shortcut">Ctrl+N</span>
              </button>
              <button
                type="button"
                class="menu-item"
                role="menuitem"
                (click)="run('menu-file', emitOpenProject)"
              >
                <span class="menu-label"><span class="menu-check" aria-hidden="true"></span>Abrir proyecto .sketyr…</span>
                <span class="shortcut">Ctrl+O</span>
              </button>
              <hr class="menu-sep" />
              <button
                type="button"
                class="menu-item"
                role="menuitem"
                (click)="run('menu-file', save)"
              >
                <span class="menu-label"><span class="menu-check" aria-hidden="true"></span>Guardar</span>
                <span class="shortcut">Ctrl+S</span>
              </button>
              <button
                type="button"
                class="menu-item"
                role="menuitem"
                (click)="run('menu-file', saveAs)"
              >
                <span class="menu-label"><span class="menu-check" aria-hidden="true"></span>Guardar como…</span>
                <span class="shortcut">Ctrl+Shift+S</span>
              </button>
              <hr class="menu-sep" />
              <button
                type="button"
                class="menu-item"
                role="menuitem"
                (click)="run('menu-file', openExportPanel)"
              >
                <span class="menu-label"><span class="menu-check" aria-hidden="true"></span>Panel de exportación…</span>
                <span class="shortcut">Ctrl+Shift+E</span>
              </button>
              <button
                type="button"
                class="menu-item"
                role="menuitem"
                (click)="run('menu-file', exportCompositePng)"
              >
                <span class="menu-label"><span class="menu-check" aria-hidden="true"></span>Exportar PNG compuesto…</span>
              </button>
              <button
                type="button"
                class="menu-item"
                role="menuitem"
                (click)="run('menu-file', exportSeparateLayers)"
              >
                <span class="menu-label"><span class="menu-check" aria-hidden="true"></span>Exportar capas separadas…</span>
              </button>
              <button
                type="button"
                class="menu-item"
                role="menuitem"
                (click)="run('menu-file', copyToClipboard)"
              >
                <span class="menu-label"><span class="menu-check" aria-hidden="true"></span>Copiar imagen al portapapeles</span>
              </button>
            </div>
          </div>

          <!-- Editar -->
          <button
            id="menu-trigger-edit"
            type="button"
            class="menu-trigger"
            role="menuitem"
            aria-haspopup="menu"
            [attr.aria-expanded]="openMenuId() === 'menu-edit'"
            popovertarget="menu-edit"
            tabindex="-1"
            style="anchor-name: --menu-edit"
            (pointerenter)="onTriggerHover('menu-edit')"
          >
            Editar
          </button>
          <div
            id="menu-edit"
            popover="auto"
            class="app-menu-popover"
            style="position-anchor: --menu-edit"
            (toggle)="onPopoverToggle($event, 'menu-edit', 'menu-trigger-edit')"
          >
            <div
              class="menu-list"
              role="menu"
              aria-labelledby="menu-trigger-edit"
              (keydown)="onMenuListKeydown($event, 'menu-edit')"
            >
              <button
                type="button"
                class="menu-item"
                role="menuitem"
                [disabled]="!engine.history().canUndo"
                (click)="run('menu-edit', undo)"
              >
                <span class="menu-label"><span class="menu-check" aria-hidden="true"></span>Deshacer</span>
                <span class="shortcut">Ctrl+Z</span>
              </button>
              <button
                type="button"
                class="menu-item"
                role="menuitem"
                [disabled]="!engine.history().canRedo"
                (click)="run('menu-edit', redo)"
              >
                <span class="menu-label"><span class="menu-check" aria-hidden="true"></span>Rehacer</span>
                <span class="shortcut">Ctrl+Shift+Z</span>
              </button>
              <hr class="menu-sep" />
              <button
                type="button"
                class="menu-item"
                role="menuitem"
                [disabled]="engine.stats().totalTileCount === 0"
                (click)="run('menu-edit', clearActiveLayer)"
              >
                <span class="menu-label"><span class="menu-check" aria-hidden="true"></span>Limpiar capa activa</span>
              </button>
              <button
                type="button"
                class="menu-item"
                role="menuitem"
                (click)="run('menu-edit', resetPresets)"
              >
                <span class="menu-label"><span class="menu-check" aria-hidden="true"></span>Restablecer pinceles de fábrica</span>
              </button>
            </div>
          </div>

          <!-- Capa -->
          <button
            id="menu-trigger-layer"
            type="button"
            class="menu-trigger"
            role="menuitem"
            aria-haspopup="menu"
            [attr.aria-expanded]="openMenuId() === 'menu-layer'"
            popovertarget="menu-layer"
            tabindex="-1"
            style="anchor-name: --menu-layer"
            (pointerenter)="onTriggerHover('menu-layer')"
          >
            Capa
          </button>
          <div
            id="menu-layer"
            popover="auto"
            class="app-menu-popover"
            style="position-anchor: --menu-layer"
            (toggle)="onPopoverToggle($event, 'menu-layer', 'menu-trigger-layer')"
          >
            <div
              class="menu-list"
              role="menu"
              aria-labelledby="menu-trigger-layer"
              (keydown)="onMenuListKeydown($event, 'menu-layer')"
            >
              <button
                type="button"
                class="menu-item"
                role="menuitem"
                (click)="run('menu-layer', addLayer)"
              >
                <span class="menu-label"><span class="menu-check" aria-hidden="true"></span>Nueva capa</span>
              </button>
              <button
                type="button"
                class="menu-item"
                role="menuitem"
                (click)="run('menu-layer', duplicateLayer)"
              >
                <span class="menu-label"><span class="menu-check" aria-hidden="true"></span>Duplicar capa activa</span>
              </button>
              <button
                type="button"
                class="menu-item"
                role="menuitem"
                [disabled]="engine.activeLayerIndex() <= 0"
                (click)="run('menu-layer', mergeLayerDown)"
              >
                <span class="menu-label"><span class="menu-check" aria-hidden="true"></span>Combinar hacia abajo</span>
              </button>
              <hr class="menu-sep" />
              <button
                type="button"
                class="menu-item"
                role="menuitemcheckbox"
                [attr.aria-checked]="!!engine.activeLayer()?.alphaLock"
                (click)="run('menu-layer', toggleAlphaLock)"
              >
                <span class="menu-label">
                  <span class="menu-check" aria-hidden="true">{{ engine.activeLayer()?.alphaLock ? '✓' : '' }}</span>
                  Bloquear alfa (Alpha Lock)
                </span>
              </button>
              <button
                type="button"
                class="menu-item"
                role="menuitemcheckbox"
                [attr.aria-checked]="!!engine.activeLayer()?.clippingMask"
                [disabled]="engine.activeLayerIndex() <= 0"
                (click)="run('menu-layer', toggleClippingMask)"
              >
                <span class="menu-label">
                  <span class="menu-check" aria-hidden="true">{{ engine.activeLayer()?.clippingMask ? '✓' : '' }}</span>
                  Máscara de recorte
                </span>
              </button>
              <button
                type="button"
                class="menu-item"
                role="menuitemcheckbox"
                [attr.aria-checked]="!!engine.activeLayer()?.bluePencilTint?.enabled"
                (click)="run('menu-layer', toggleBluePencil)"
              >
                <span class="menu-label">
                  <span class="menu-check" aria-hidden="true">{{ engine.activeLayer()?.bluePencilTint?.enabled ? '✓' : '' }}</span>
                  Tinte Blue Pencil
                </span>
              </button>
            </div>
          </div>

          <!-- Vista -->
          <button
            id="menu-trigger-view"
            type="button"
            class="menu-trigger"
            role="menuitem"
            aria-haspopup="menu"
            [attr.aria-expanded]="openMenuId() === 'menu-view'"
            popovertarget="menu-view"
            tabindex="-1"
            style="anchor-name: --menu-view"
            (pointerenter)="onTriggerHover('menu-view')"
          >
            Vista
          </button>
          <div
            id="menu-view"
            popover="auto"
            class="app-menu-popover"
            style="position-anchor: --menu-view"
            (toggle)="onPopoverToggle($event, 'menu-view', 'menu-trigger-view')"
          >
            <div
              class="menu-list"
              role="menu"
              aria-labelledby="menu-trigger-view"
              (keydown)="onMenuListKeydown($event, 'menu-view')"
            >
              <button
                type="button"
                class="menu-item"
                role="menuitemcheckbox"
                [attr.aria-checked]="engine.silhouetteTest()"
                (click)="run('menu-view', toggleSilhouette)"
              >
                <span class="menu-label">
                  <span class="menu-check" aria-hidden="true">{{ engine.silhouetteTest() ? '✓' : '' }}</span>
                  Test de silueta
                </span>
                <span class="shortcut">V</span>
              </button>
              <button
                type="button"
                class="menu-item"
                role="menuitemcheckbox"
                [attr.aria-checked]="engine.symmetry().enabled"
                (click)="run('menu-view', toggleSymmetry)"
              >
                <span class="menu-label">
                  <span class="menu-check" aria-hidden="true">{{ engine.symmetry().enabled ? '✓' : '' }}</span>
                  Simetría
                </span>
                <span class="shortcut">S</span>
              </button>
              <button
                type="button"
                class="menu-item"
                role="menuitem"
                (click)="run('menu-view', startPlacingSymmetryAxis)"
              >
                <span class="menu-label"><span class="menu-check" aria-hidden="true"></span>Trazar eje de simetría 2 puntos</span>
                <span class="shortcut">Shift+S</span>
              </button>
              <button
                type="button"
                class="menu-item"
                role="menuitem"
                (click)="run('menu-view', centerSymmetryInView)"
              >
                <span class="menu-label"><span class="menu-check" aria-hidden="true"></span>Centrar simetría en vista</span>
              </button>
              <hr class="menu-sep" />
              <button
                type="button"
                class="menu-item"
                role="menuitemcheckbox"
                [attr.aria-checked]="engine.paper().gridEnabled"
                (click)="run('menu-view', toggleGrid)"
              >
                <span class="menu-label">
                  <span class="menu-check" aria-hidden="true">{{ engine.paper().gridEnabled ? '✓' : '' }}</span>
                  Rejilla adaptativa
                </span>
                <span class="shortcut">G</span>
              </button>
              <button
                type="button"
                class="menu-item"
                role="menuitemcheckbox"
                [attr.aria-checked]="showTileGrid()"
                (click)="run('menu-view', emitToggleTileGrid)"
              >
                <span class="menu-label">
                  <span class="menu-check" aria-hidden="true">{{ showTileGrid() ? '✓' : '' }}</span>
                  Límites tile 512×512
                </span>
              </button>
              <button
                type="button"
                class="menu-item"
                role="menuitemcheckbox"
                [attr.aria-checked]="engine.guides().visible"
                (click)="run('menu-view', toggleGuides)"
              >
                <span class="menu-label">
                  <span class="menu-check" aria-hidden="true">{{ engine.guides().visible ? '✓' : '' }}</span>
                  Guías de proporción
                </span>
              </button>
              <hr class="menu-sep" />
              <button
                type="button"
                class="menu-item"
                role="menuitemcheckbox"
                [attr.aria-checked]="engine.camera().flipX"
                (click)="run('menu-view', toggleFlipX)"
              >
                <span class="menu-label">
                  <span class="menu-check" aria-hidden="true">{{ engine.camera().flipX ? '✓' : '' }}</span>
                  Voltear vista horizontal
                </span>
                <span class="shortcut">F</span>
              </button>
              <button
                type="button"
                class="menu-item"
                role="menuitem"
                [disabled]="engine.rotationDeg() === 0"
                (click)="run('menu-view', resetRotation)"
              >
                <span class="menu-label"><span class="menu-check" aria-hidden="true"></span>Restablecer rotación</span>
                <span class="shortcut">0°</span>
              </button>
              <button
                type="button"
                class="menu-item"
                role="menuitem"
                (click)="run('menu-view', resetView)"
              >
                <span class="menu-label"><span class="menu-check" aria-hidden="true"></span>Restablecer vista</span>
                <span class="shortcut">0</span>
              </button>
              <hr class="menu-sep" />
              <button
                type="button"
                class="menu-item"
                role="menuitemcheckbox"
                [attr.aria-checked]="zenMode()"
                (click)="run('menu-view', emitToggleZen)"
              >
                <span class="menu-label">
                  <span class="menu-check" aria-hidden="true">{{ zenMode() ? '✓' : '' }}</span>
                  Modo Zen
                </span>
                <span class="shortcut">Tab</span>
              </button>
              <button
                type="button"
                class="menu-item"
                role="menuitemcheckbox"
                [attr.aria-checked]="!rightDockCollapsed()"
                (click)="run('menu-view', emitToggleRightDock)"
              >
                <span class="menu-label">
                  <span class="menu-check" aria-hidden="true">{{ !rightDockCollapsed() ? '✓' : '' }}</span>
                  Mostrar/ocultar panel derecho
                </span>
              </button>
            </div>
          </div>

          <!-- Ayuda -->
          <button
            id="menu-trigger-help"
            type="button"
            class="menu-trigger"
            role="menuitem"
            aria-haspopup="menu"
            [attr.aria-expanded]="openMenuId() === 'menu-help'"
            popovertarget="menu-help"
            tabindex="-1"
            style="anchor-name: --menu-help"
            (pointerenter)="onTriggerHover('menu-help')"
          >
            Ayuda
          </button>
          <div
            id="menu-help"
            popover="auto"
            class="app-menu-popover"
            style="position-anchor: --menu-help"
            (toggle)="onPopoverToggle($event, 'menu-help', 'menu-trigger-help')"
          >
            <div
              class="menu-list"
              role="menu"
              aria-labelledby="menu-trigger-help"
              (keydown)="onMenuListKeydown($event, 'menu-help')"
            >
              <button
                type="button"
                class="menu-item"
                role="menuitem"
                (click)="run('menu-help', openBrushesPanel)"
              >
                <span class="menu-label"><span class="menu-check" aria-hidden="true"></span>Panel de Pinceles</span>
              </button>
              <button
                type="button"
                class="menu-item"
                role="menuitem"
                (click)="run('menu-help', openLayersPanel)"
              >
                <span class="menu-label"><span class="menu-check" aria-hidden="true"></span>Panel de Capas</span>
              </button>
              <button
                type="button"
                class="menu-item"
                role="menuitem"
                (click)="run('menu-help', openGuidesPanel)"
              >
                <span class="menu-label"><span class="menu-check" aria-hidden="true"></span>Guías y Referencias</span>
              </button>
              <button
                type="button"
                class="menu-item"
                role="menuitem"
                (click)="run('menu-help', openCanvasPanel)"
              >
                <span class="menu-label"><span class="menu-check" aria-hidden="true"></span>Opciones de lienzo y atajos</span>
              </button>
            </div>
          </div>
        </nav>

        <!-- Center project pill -->
        <div class="title-center" data-tauri-drag-region>
          <span class="project-pill">
            @if (engine.dirty()) {
              <span class="dirty-dot" title="Cambios sin guardar" aria-label="Cambios sin guardar"></span>
            } @else {
              <span class="clean-dot" title="Guardado" aria-hidden="true"></span>
            }
            <span class="name">{{ engine.documentName() }}</span>
            <span class="sep">·</span>
            <span class="meta mono">{{ engine.zoomPercent() }}%</span>
          </span>
        </div>

        <!-- Compact right actions + window controls -->
        <div class="right-controls">
          <button
            type="button"
            class="icon-action"
            [disabled]="!engine.history().canUndo"
            title="Deshacer (Ctrl+Z)"
            aria-label="Deshacer"
            (click)="engine.undo()"
          >
            <app-icon name="undo" [size]="15" />
          </button>

          <button
            type="button"
            class="icon-action"
            [disabled]="!engine.history().canRedo"
            title="Rehacer (Ctrl+Shift+Z)"
            aria-label="Rehacer"
            (click)="engine.redo()"
          >
            <app-icon name="redo" [size]="15" />
          </button>

          <button
            type="button"
            class="icon-action"
            [class.warm-active]="engine.silhouetteTest()"
            title="Test de silueta (V)"
            aria-label="Test de silueta"
            (click)="engine.toggleSilhouetteTest()"
          >
            <app-icon name="silhouette" [size]="15" />
          </button>

          <button
            type="button"
            class="icon-action"
            [class.active]="engine.symmetry().enabled"
            title="Simetría (S)"
            aria-label="Simetría"
            (click)="engine.toggleSymmetry()"
          >
            <app-icon name="symmetry" [size]="15" />
          </button>

          <button
            type="button"
            class="icon-action"
            [class.active]="!rightDockCollapsed()"
            title="Mostrar/ocultar panel derecho"
            aria-label="Alternar panel derecho"
            (click)="toggleRightDock.emit()"
          >
            <app-icon name="panel-right" [size]="15" />
          </button>

          @if (windowService.isTauri) {
            <div class="win-controls">
              <button
                type="button"
                class="win-btn"
                title="Minimizar"
                aria-label="Minimizar"
                (click)="windowService.minimize()"
              >
                <app-icon name="minimize" [size]="12" />
              </button>
              <button
                type="button"
                class="win-btn"
                title="Maximizar / Restaurar"
                aria-label="Maximizar"
                (click)="windowService.toggleMaximize()"
              >
                <app-icon name="maximize" [size]="11" />
              </button>
              <button
                type="button"
                class="win-btn close"
                title="Cerrar"
                aria-label="Cerrar"
                (click)="windowService.close()"
              >
                <app-icon name="close" [size]="12" />
              </button>
            </div>
          } @else {
            <span class="web-badge">Modo web</span>
          }
        </div>
      </div>
    </header>
  `,
  styles: `
    :host {
      display: block;
      width: 100%;
      flex-shrink: 0;
    }

    .topbar-shell {
      height: 36px;
      flex-shrink: 0;
      background: var(--bg-panel);
      border-bottom: 1px solid var(--border-subtle);
      display: flex;
      align-items: stretch;
      z-index: 20;
    }

    .title-bar {
      flex: 1;
      display: grid;
      grid-template-columns: auto auto 1fr auto;
      align-items: center;
      gap: 6px;
      padding-left: 8px;
      min-width: 0;
    }

    .brand-btn {
      width: 28px;
      height: 28px;
      padding: 0;
      border: 0;
      border-radius: var(--radius-sm);
      background: transparent;
      display: inline-flex;
      align-items: center;
      justify-content: center;
    }

    .brand-btn:hover {
      background: var(--bg-surface-hover);
    }

    .menubar {
      display: inline-flex;
      align-items: center;
    }

    .menu-trigger {
      height: 26px;
      padding: 0 9px;
      border: 0;
      border-radius: var(--radius-sm);
      background: transparent;
      color: var(--text-secondary);
      font-size: 12px;
      font-weight: 500;
    }

    .menu-trigger:hover,
    .menu-trigger[aria-expanded='true'] {
      background: var(--bg-surface-hover);
      color: var(--text-primary);
    }

    .menu-list {
      display: flex;
      flex-direction: column;
      gap: 1px;
    }

    .menu-item {
      height: 28px;
      padding: 0 10px 0 6px;
      border: 0;
      border-radius: var(--radius-sm);
      background: transparent;
      color: var(--text-primary);
      font-size: 12px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 18px;
      text-align: left;
    }

    .menu-item:hover:not(:disabled) {
      background: var(--accent-dim);
      color: var(--accent-hover);
    }

    .menu-item:disabled {
      opacity: 0.38;
      cursor: default;
    }

    .menu-label {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      white-space: nowrap;
    }

    .menu-check {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 12px;
      font-size: 11px;
      color: var(--accent);
      flex-shrink: 0;
    }

    .menu-sep {
      border: 0;
      border-top: 1px solid var(--border-subtle);
      margin: 4px 2px;
    }

    .shortcut {
      font-family: var(--font-mono);
      font-size: 10.5px;
      color: var(--text-muted);
      white-space: nowrap;
    }

    .title-center {
      display: flex;
      align-items: center;
      justify-content: center;
      min-width: 0;
      height: 100%;
    }

    .project-pill {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 2px 10px;
      border-radius: 999px;
      background: var(--bg-surface);
      border: 1px solid var(--border-subtle);
      font-size: 11.5px;
      max-width: 420px;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .dirty-dot,
    .clean-dot {
      width: 6px;
      height: 6px;
      border-radius: 50%;
      flex-shrink: 0;
    }

    .clean-dot {
      background: #10b981;
    }

    .dirty-dot {
      background: var(--warm);
    }

    .project-pill .name {
      font-weight: 600;
      color: var(--text-primary);
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .project-pill .sep {
      color: var(--text-muted);
    }

    .project-pill .meta {
      color: var(--accent);
      font-size: 11px;
    }

    .mono {
      font-family: var(--font-mono);
    }

    .right-controls {
      display: inline-flex;
      align-items: center;
      height: 100%;
      gap: 4px;
      padding-right: 4px;
    }

    .icon-action {
      width: 26px;
      height: 26px;
      padding: 0;
      border: 0;
      border-radius: var(--radius-sm);
      background: transparent;
      color: var(--text-secondary);
      display: inline-flex;
      align-items: center;
      justify-content: center;
    }

    .icon-action:hover:not(:disabled) {
      background: var(--bg-surface-hover);
      color: var(--text-primary);
    }

    .icon-action.active {
      color: var(--accent-hover);
    }

    .icon-action.warm-active {
      background: var(--warm-dim);
      color: var(--warm-hover);
    }

    .icon-action:disabled {
      opacity: 0.3;
      cursor: default;
    }

    .win-controls {
      display: inline-flex;
      height: 100%;
      margin-left: 4px;
    }

    .win-btn {
      width: 38px;
      height: 100%;
      padding: 0;
      border: 0;
      background: transparent;
      color: var(--text-secondary);
      display: inline-flex;
      align-items: center;
      justify-content: center;
    }

    .win-btn:hover {
      background: var(--bg-surface-hover);
      color: var(--text-primary);
    }

    .win-btn.close:hover {
      background: var(--danger);
      color: #fff;
    }

    .web-badge {
      font-size: 10px;
      color: var(--text-muted);
      padding: 2px 6px;
      margin: 0 4px;
      border: 1px solid var(--border-subtle);
      border-radius: var(--radius-sm);
    }
  `,
})
export class TitlebarComponent {
  readonly engine = inject(WasmEngineService);
  readonly projectIo = inject(ProjectIoService);
  readonly windowService = inject(WindowService);

  readonly zenMode = input(false);
  readonly showTileGrid = input(false);
  readonly rightDockCollapsed = input(false);

  readonly toggleZen = output<void>();
  readonly toggleTileGrid = output<void>();
  readonly toggleRightDock = output<void>();
  readonly openProject = output<void>();
  readonly selectInspectorTab = output<InspectorTab>();

  readonly openMenuId = signal<string | null>(null);

  private readonly menuIds = [
    'menu-file',
    'menu-edit',
    'menu-layer',
    'menu-view',
    'menu-help',
  ];

  run(popoverId: string, action: () => void): void {
    const el = document.getElementById(popoverId) as PopoverElement | null;
    try {
      el?.hidePopover?.();
    } catch {
      // ignore if already closed
    }
    if (this.openMenuId() === popoverId) {
      this.openMenuId.set(null);
    }
    action();
  }

  onTriggerHover(targetId: string): void {
    const openMenu = this.menuIds
      .map((id) => document.getElementById(id) as PopoverElement | null)
      .find((el) => this.isPopoverOpen(el));
    if (!openMenu || openMenu.id === targetId) return;
    try {
      openMenu.hidePopover?.();
    } catch {
      // ignore
    }
    const next = document.getElementById(targetId) as PopoverElement | null;
    try {
      next?.showPopover?.();
    } catch {
      // ignore
    }
  }

  onPopoverToggle(event: Event, menuId: string, triggerId: string): void {
    const newState = (event as ToggleEvent).newState;
    if (newState === 'open') {
      this.openMenuId.set(menuId);
      const supportsAnchor =
        typeof CSS !== 'undefined' &&
        typeof CSS.supports === 'function' &&
        CSS.supports('position-area: block-end');
      if (!supportsAnchor) {
        const trigger = document.getElementById(triggerId);
        const menu = document.getElementById(menuId);
        if (trigger && menu) {
          const rect = trigger.getBoundingClientRect();
          const menuWidth = menu.offsetWidth || 232;
          const clampedLeft = Math.max(
            8,
            Math.min(Math.round(rect.left), window.innerWidth - menuWidth - 8),
          );
          menu.style.left = `${clampedLeft}px`;
          menu.style.top = `${Math.round(rect.bottom + 4)}px`;
        }
      }
    } else if (newState === 'closed' && this.openMenuId() === menuId) {
      this.openMenuId.set(null);
    }
  }

  onMenubarKeydown(event: KeyboardEvent): void {
    const triggers = Array.from(
      document.querySelectorAll<HTMLButtonElement>('.menubar > button.menu-trigger'),
    );
    const active = document.activeElement as HTMLButtonElement | null;
    const idx = triggers.indexOf(active!);
    if (idx < 0) return;

    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault();
      const dir = event.key === 'ArrowRight' ? 1 : -1;
      const nextIdx = (idx + dir + triggers.length) % triggers.length;
      triggers.forEach((t, i) => (t.tabIndex = i === nextIdx ? 0 : -1));
      const cur = document.getElementById(this.menuIds[idx]) as PopoverElement | null;
      const wasOpen = this.isPopoverOpen(cur);
      try {
        cur?.hidePopover?.();
      } catch {
        // ignore
      }
      triggers[nextIdx].focus();
      if (wasOpen) {
        const nxt = document.getElementById(this.menuIds[nextIdx]) as PopoverElement | null;
        try {
          nxt?.showPopover?.();
        } catch {
          // ignore
        }
      }
      return;
    }

    if (event.key === 'ArrowDown' || event.key === 'Home' || event.key === 'End') {
      event.preventDefault();
      const menuId = this.menuIds[idx];
      const menu = document.getElementById(menuId) as PopoverElement | null;
      if (!this.isPopoverOpen(menu)) {
        try {
          menu?.showPopover?.();
        } catch {
          // ignore
        }
      }
      const items = this.getEnabledItems(menu);
      if (items.length > 0) {
        const target = event.key === 'End' ? items[items.length - 1] : items[0];
        target.focus({ preventScroll: true });
      }
    }
  }

  onMenuListKeydown(event: KeyboardEvent, menuId: string): void {
    const idx = this.menuIds.indexOf(menuId);
    if (idx < 0) return;

    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault();
      const triggers = Array.from(
        document.querySelectorAll<HTMLButtonElement>('.menubar > button.menu-trigger'),
      );
      const dir = event.key === 'ArrowRight' ? 1 : -1;
      const nextIdx = (idx + dir + this.menuIds.length) % this.menuIds.length;
      triggers.forEach((t, i) => (t.tabIndex = i === nextIdx ? 0 : -1));
      const cur = document.getElementById(menuId) as PopoverElement | null;
      try {
        cur?.hidePopover?.();
      } catch {
        // ignore
      }
      triggers[nextIdx]?.focus();
      const nxt = document.getElementById(this.menuIds[nextIdx]) as PopoverElement | null;
      try {
        nxt?.showPopover?.();
      } catch {
        // ignore
      }
      return;
    }

    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    const menu = document.getElementById(menuId);
    const items = this.getEnabledItems(menu);
    if (items.length === 0) return;
    event.preventDefault();
    const current = items.indexOf(document.activeElement as HTMLButtonElement);
    const next =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? items.length - 1
          : current < 0
            ? event.key === 'ArrowUp'
              ? items.length - 1
              : 0
            : (current + (event.key === 'ArrowUp' ? -1 : 1) + items.length) % items.length;
    items[next].focus({ preventScroll: true });
  }

  private isPopoverOpen(el: PopoverElement | null): boolean {
    if (!el) return false;
    try {
      return el.matches(':popover-open');
    } catch {
      return el.classList.contains(':popover-open');
    }
  }

  private getEnabledItems(menu: HTMLElement | null): HTMLButtonElement[] {
    if (!menu) return [];
    return Array.from(menu.querySelectorAll<HTMLButtonElement>('button.menu-item')).filter(
      (btn) => !btn.disabled,
    );
  }

  // Archivo
  newProject = () => void this.projectIo.newProject();
  emitOpenProject = () => this.openProject.emit();
  save = () => void this.projectIo.saveProject(false);
  saveAs = () => void this.projectIo.saveProject(true);
  openExportPanel = () => this.selectInspectorTab.emit('export');
  exportCompositePng = () =>
    void this.projectIo.exportCompositePng({ includePaper: false, applyBluePencil: true });
  exportSeparateLayers = () =>
    void this.projectIo.exportSeparateLayers({ includePaper: false, applyBluePencil: true });
  copyToClipboard = () =>
    void this.projectIo.copyToClipboard({ includePaper: false, applyBluePencil: true });

  // Editar
  undo = () => this.engine.undo();
  redo = () => this.engine.redo();
  clearActiveLayer = () => this.engine.clearActiveLayer();
  resetPresets = () => this.engine.resetBuiltinPresets();

  // Capa
  addLayer = () => this.engine.addLayer();
  duplicateLayer = () => this.engine.duplicateLayer(this.engine.activeLayerIndex());
  mergeLayerDown = () => this.engine.mergeLayerDown(this.engine.activeLayerIndex());
  toggleAlphaLock = () => this.engine.toggleLayerAlphaLock(this.engine.activeLayerIndex());
  toggleClippingMask = () => this.engine.toggleLayerClippingMask(this.engine.activeLayerIndex());
  toggleBluePencil = () => this.engine.toggleLayerBluePencil(this.engine.activeLayerIndex());

  // Vista
  toggleSilhouette = () => this.engine.toggleSilhouetteTest();
  toggleSymmetry = () => this.engine.toggleSymmetry();
  startPlacingSymmetryAxis = () => this.engine.startPlacingSymmetryAxis();
  centerSymmetryInView = () => this.engine.centerSymmetryInView();
  toggleGrid = () => this.engine.toggleGrid();
  emitToggleTileGrid = () => this.toggleTileGrid.emit();
  toggleGuides = () => this.engine.setGuidesVisible(!this.engine.guides().visible);
  toggleFlipX = () => this.engine.toggleFlipX();
  resetRotation = () => this.engine.resetRotation();
  resetView = () => this.engine.resetView();
  emitToggleZen = () => this.toggleZen.emit();
  emitToggleRightDock = () => this.toggleRightDock.emit();

  // Ayuda
  openBrushesPanel = () => this.selectInspectorTab.emit('brushes');
  openLayersPanel = () => this.selectInspectorTab.emit('layers');
  openGuidesPanel = () => this.selectInspectorTab.emit('ideation');
  openCanvasPanel = () => this.selectInspectorTab.emit('canvas');

  onDragMouseDown(event: MouseEvent): void {
    if (!this.windowService.isTauri || event.button !== 0) return;
    const target = event.target as HTMLElement;
    if (target.closest('button, input, select, [popover]')) return;
    void this.windowService.startDragging();
  }

  onTitlebarDoubleClick(event: MouseEvent): void {
    if (!this.windowService.isTauri) return;
    const target = event.target as HTMLElement;
    if (target.closest('button, input, select, [popover]')) return;
    void this.windowService.toggleMaximize();
  }
}
