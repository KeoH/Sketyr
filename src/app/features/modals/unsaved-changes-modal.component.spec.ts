import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { UnsavedChangesModalComponent } from './unsaved-changes-modal.component';

describe('UnsavedChangesModalComponent', () => {
  it('resolves discard, cancel, and empty returnValue (Esc) properly', async () => {
    await TestBed.configureTestingModule({
      imports: [UnsavedChangesModalComponent],
    }).compileComponents();

    const fixture = TestBed.createComponent(UnsavedChangesModalComponent);
    fixture.detectChanges();

    const dlg = fixture.nativeElement.querySelector('dialog') as HTMLDialogElement;
    dlg.showModal = vi.fn();

    // Case 1: Discard without Save button
    const p1 = fixture.componentInstance.confirm({
      projectName: 'guerrera.sketyr',
      actionLabel: 'cerrar la aplicación',
      allowSave: false,
    });
    fixture.detectChanges();
    expect(dlg.showModal).toHaveBeenCalledTimes(1);
    expect(fixture.nativeElement.textContent).toContain('guerrera.sketyr');
    expect(fixture.nativeElement.querySelector('button[value="save"]')).toBeNull();

    dlg.returnValue = 'discard';
    dlg.dispatchEvent(new Event('close'));
    expect(await p1).toBe('discard');
    expect(dlg.returnValue).toBe('');

    // Case 2: Esc / dismissed without choosing resolves 'cancel'
    const p2 = fixture.componentInstance.confirm({
      projectName: 'guerrera.sketyr',
      actionLabel: 'cerrar la aplicación',
      allowSave: true,
    });
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('button[value="save"]')).not.toBeNull();

    dlg.returnValue = '';
    dlg.dispatchEvent(new Event('close'));
    expect(await p2).toBe('cancel');

    // Case 3: Save button choice
    const p3 = fixture.componentInstance.confirm({
      projectName: 'guerrera.sketyr',
      actionLabel: 'cerrar la aplicación',
      allowSave: true,
    });
    dlg.returnValue = 'save';
    dlg.dispatchEvent(new Event('close'));
    expect(await p3).toBe('save');
  });
});
