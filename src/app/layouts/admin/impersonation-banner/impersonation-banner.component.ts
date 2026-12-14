import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { AuthService } from '../../../core/services/auth.service';

/**
 * Sticky notice shown while an admin is signed in as a representative, with
 * the single way back to the admin's own session.
 */
@Component({
  selector: 'app-impersonation-banner',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (auth.impersonation(); as session) {
      <div class="imp-banner" role="status">
        <span class="imp-banner__text">
          أنت داخل بحساب المندوب <strong>{{ session.impersonatedUserName }}</strong>
        </span>
        <button
          type="button"
          class="btn btn-sm imp-banner__btn"
          [disabled]="leaving()"
          (click)="leave()"
        >
          @if (leaving()) {
            <span class="spinner-border spinner-border-sm" aria-hidden="true"></span>
          }
          رجوع لحسابي
        </button>
      </div>
    }
  `,
  styles: [
    `
      .imp-banner {
        position: sticky;
        top: 0;
        z-index: 1030;
        display: flex;
        align-items: center;
        justify-content: center;
        flex-wrap: wrap;
        gap: 12px;
        padding: 8px 16px;
        background: #b45309;
        color: #fff;
        font-size: 13px;
        box-shadow: 0 2px 8px rgba(0, 0, 0, 0.15);
      }
      .imp-banner__btn {
        background: #fff;
        color: #b45309;
        font-weight: 600;
        border: 0;
        display: inline-flex;
        align-items: center;
        gap: 6px;
      }
    `,
  ],
})
export class ImpersonationBannerComponent {
  protected readonly auth = inject(AuthService);
  protected readonly leaving = signal(false);

  protected leave(): void {
    this.leaving.set(true);
    this.auth.endImpersonation();
  }
}
