import { Injectable, signal } from '@angular/core';
import { getCurrentWindow } from '@tauri-apps/api/window';

@Injectable({ providedIn: 'root' })
export class WindowService {
  readonly isTauri = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
  readonly isMaximized = signal(false);

  async init(): Promise<void> {
    if (!this.isTauri) return;
    try {
      const win = getCurrentWindow();
      this.isMaximized.set(await win.isMaximized());
    } catch {
      // Ignore outside Tauri runtime
    }
  }

  async minimize(): Promise<void> {
    if (!this.isTauri) return;
    await getCurrentWindow().minimize();
  }

  async toggleMaximize(): Promise<void> {
    if (!this.isTauri) return;
    const win = getCurrentWindow();
    await win.toggleMaximize();
    this.isMaximized.set(await win.isMaximized());
  }

  async startDragging(): Promise<void> {
    if (!this.isTauri) return;
    await getCurrentWindow().startDragging();
  }

  async close(): Promise<void> {
    if (!this.isTauri) return;
    await getCurrentWindow().close();
  }
}
