import { ChangeDetectionStrategy, Component, input } from '@angular/core';

export type IconName =
  | 'brush'
  | 'eraser'
  | 'pencil'
  | 'alpha-lock'
  | 'clipping-mask'
  | 'lock'
  | 'unlock'
  | 'eye'
  | 'eye-off'
  | 'plus'
  | 'duplicate'
  | 'up'
  | 'down'
  | 'merge-down'
  | 'trash'
  | 'flip-h'
  | 'import'
  | 'export'
  | 'undo'
  | 'redo'
  | 'silhouette'
  | 'symmetry'
  | 'panel-right'
  | 'minimize'
  | 'maximize'
  | 'close';

@Component({
  selector: 'app-icon',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <svg
      [attr.width]="size()"
      [attr.height]="size()"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      [attr.stroke-width]="stroke()"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      @switch (name()) {
        @case ('brush') {
          <path d="M12 19l7-7 3 3-7 7-3-3z" />
          <path d="M18 13l-1.5-7.5L2 2l3.5 14.5L13 18l5-5z" />
        }
        @case ('eraser') {
          <path d="m7 21-4.3-4.3c-1-1-1-2.5 0-3.4l9.6-9.6c1-1 2.5-1 3.4 0l5.6 5.6c1 1 1 2.5 0 3.4L13 21" />
          <path d="M22 21H7" />
          <path d="m5 11 9 9" />
        }
        @case ('pencil') {
          <path d="M17 3a2.8 2.8 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z" />
        }
        @case ('alpha-lock') {
          <rect x="3" y="3" width="6" height="6" fill="currentColor" stroke="none" opacity="0.85" />
          <rect x="9" y="9" width="6" height="6" fill="currentColor" stroke="none" opacity="0.55" />
          <rect x="3" y="15" width="6" height="6" fill="currentColor" stroke="none" opacity="0.55" />
          <rect x="15" y="3" width="6" height="6" fill="currentColor" stroke="none" opacity="0.55" />
          <rect x="13" y="14" width="8" height="7" rx="1.5" />
          <path d="M15 14v-2a2 2 0 0 1 4 0v2" />
        }
        @case ('clipping-mask') {
          <polyline points="15 10 20 15 15 20" />
          <path d="M4 4v7a4 4 0 0 0 4 4h12" />
        }
        @case ('lock') {
          <rect x="4" y="11" width="16" height="10" rx="2" />
          <path d="M8 11V7a4 4 0 0 1 8 0v4" />
        }
        @case ('unlock') {
          <rect x="4" y="11" width="16" height="10" rx="2" />
          <path d="M8 11V7a4 4 0 0 1 7.8-1.2" />
        }
        @case ('eye') {
          <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z" />
          <circle cx="12" cy="12" r="3" />
        }
        @case ('eye-off') {
          <path d="M9.88 9.88a3 3 0 1 0 4.24 4.24" />
          <path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68" />
          <path d="M6.61 6.61A13.526 13.526 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61" />
          <line x1="2" y1="2" x2="22" y2="22" />
        }
        @case ('plus') {
          <path d="M12 5v14M5 12h14" />
        }
        @case ('duplicate') {
          <rect x="9" y="9" width="11" height="11" rx="2" />
          <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
        }
        @case ('up') {
          <polyline points="18 15 12 9 6 15" />
        }
        @case ('down') {
          <polyline points="6 9 12 15 18 9" />
        }
        @case ('merge-down') {
          <path d="M12 3v12" />
          <polyline points="7 10 12 15 17 10" />
          <path d="M4 19h16" />
        }
        @case ('trash') {
          <path d="M3 6h18" />
          <path d="M8 6V4h8v2" />
          <path d="M19 6l-1 14H6L5 6" />
        }
        @case ('flip-h') {
          <path d="M12 3v18" stroke-dasharray="2.5 2.5" />
          <polygon points="8 7 3 12 8 17 8 7" />
          <polygon points="16 7 21 12 16 17 16 7" opacity="0.55" />
        }
        @case ('import') {
          <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
          <polyline points="17 8 12 3 7 8" />
          <line x1="12" y1="3" x2="12" y2="15" />
        }
        @case ('export') {
          <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
          <polyline points="7 10 12 15 17 10" />
          <line x1="12" y1="15" x2="12" y2="3" />
        }
        @case ('undo') {
          <path d="M3 7v6h6" />
          <path d="M21 17a9 9 0 0 0-9-9 9 9 0 0 0-6 2.3L3 13" />
        }
        @case ('redo') {
          <path d="M21 7v6h-6" />
          <path d="M3 17a9 9 0 0 1 9-9 9 9 0 0 1 6 2.3L21 13" />
        }
        @case ('silhouette') {
          <circle cx="12" cy="12" r="9" />
          <path d="M12 3a9 9 0 0 0 0 18z" fill="currentColor" stroke="none" />
        }
        @case ('symmetry') {
          <line x1="12" y1="3" x2="12" y2="21" stroke-dasharray="2.5 2.5" />
          <polygon points="9 7 4 12 9 17" />
          <polygon points="15 7 20 12 15 17" opacity="0.55" />
        }
        @case ('panel-right') {
          <rect x="3" y="4" width="18" height="16" rx="2" />
          <line x1="15" y1="4" x2="15" y2="20" />
        }
        @case ('minimize') {
          <line x1="5" y1="12" x2="19" y2="12" />
        }
        @case ('maximize') {
          <rect x="4" y="4" width="16" height="16" rx="1" />
        }
        @case ('close') {
          <path d="M18 6 6 18M6 6l12 12" />
        }
      }
    </svg>
  `,
  styles: `
    :host {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      line-height: 0;
      flex-shrink: 0;
    }
  `,
})
export class IconComponent {
  readonly name = input.required<IconName>();
  readonly size = input(15);
  readonly stroke = input(1.8);
}
