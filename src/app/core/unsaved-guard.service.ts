import { Injectable, inject } from '@angular/core';
import { WasmEngineService } from './wasm-engine.service';

export type UnsavedChoice = 'save' | 'discard' | 'cancel';

export interface UnsavedConfirmRequest {
  projectName: string;
  actionLabel: string;
  allowSave?: boolean;
}

@Injectable({ providedIn: 'root' })
export class UnsavedGuardService {
  private readonly engine = inject(WasmEngineService);
  private handler: ((req: UnsavedConfirmRequest) => Promise<UnsavedChoice>) | null = null;

  register(fn: (req: UnsavedConfirmRequest) => Promise<UnsavedChoice>): void {
    this.handler = fn;
  }

  unregister(): void {
    this.handler = null;
  }

  async confirm(actionLabel: string, allowSave = false): Promise<UnsavedChoice> {
    if (!this.engine.dirty() || !this.handler) {
      return 'discard';
    }
    return this.handler({
      projectName: this.engine.documentName(),
      actionLabel,
      allowSave,
    });
  }

  async confirmIfNeeded(
    actionLabel: string,
    allowSave = false,
    onSave?: () => Promise<boolean>,
  ): Promise<boolean> {
    if (!this.engine.dirty()) {
      return true;
    }
    const choice = await this.confirm(actionLabel, allowSave);
    if (choice === 'save') {
      return onSave ? onSave() : false;
    }
    return choice === 'discard';
  }
}
