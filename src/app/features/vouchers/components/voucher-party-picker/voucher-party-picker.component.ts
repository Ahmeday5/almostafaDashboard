import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  HostListener,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Subject, catchError, debounceTime, of, switchMap, tap } from 'rxjs';

import { VouchersService } from '../../services/vouchers.service';
import { VoucherParty } from '../../models/voucher.model';
import { RelatedPartyTypeCode } from '../../enums/voucher.enums';

const SEARCH_DEBOUNCE_MS = 300;

/** `"الاسم — typeAr — phone"` — the single display format for a party hit. */
export function formatVoucherParty(p: Pick<VoucherParty, 'name' | 'typeAr' | 'phone'>): string {
  return [p.name, p.typeAr, p.phone].filter(Boolean).join(' — ');
}

/**
 * Server-side counterparty autocomplete over `GET /dashboard/vouchers/parties`.
 *
 * Search is debounced and `switchMap`-ed so only the latest term's response
 * is ever rendered. The picker holds no form state of its own: it emits the
 * chosen party and the parent writes `relatedPartyType` / `relatedPartyId`.
 */
@Component({
  selector: 'app-voucher-party-picker',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="vpp" [class.vpp--disabled]="disabled()">
      @if (selected(); as s) {
        <div class="form-control vpp__chip" [class.is-invalid]="invalid()">
          <span class="vpp__chip-text">{{ display(s) }}</span>
          @if (!disabled()) {
            <button type="button" class="vpp__clear" aria-label="تغيير الجهة" (click)="clear()">×</button>
          }
        </div>
      } @else {
        <input
          type="text"
          class="form-control"
          [class.is-invalid]="invalid()"
          [placeholder]="placeholder()"
          [value]="term()"
          [disabled]="disabled()"
          autocomplete="off"
          (focus)="onFocus()"
          (input)="onInput($any($event.target).value)"
          (keydown)="onKeydown($event)"
        />
        @if (open()) {
          <ul class="vpp__panel" role="listbox">
            @if (loading()) {
              <li class="vpp__state">
                <span class="spinner-border spinner-border-sm" aria-hidden="true"></span> جاري البحث...
              </li>
            } @else {
              @for (p of results(); track p.type + '-' + p.id; let i = $index) {
                <li
                  role="option"
                  class="vpp__opt"
                  [class.vpp__opt--active]="i === activeIndex()"
                  [attr.aria-selected]="i === activeIndex()"
                  (mousedown)="$event.preventDefault(); pick(p)"
                  (mouseenter)="activeIndex.set(i)"
                >
                  <span class="fw-600">{{ p.name }}</span>
                  <span class="vpp__meta">— {{ p.typeAr }}@if (p.phone) { — <span dir="ltr">{{ p.phone }}</span>}</span>
                </li>
              } @empty {
                <li class="vpp__state">لا توجد نتائج</li>
              }
            }
          </ul>
        }
      }
    </div>
  `,
  styles: [
    `
      :host { display: block; }
      .vpp { position: relative; }
      .vpp--disabled { opacity: .7; }
      .vpp__chip { display: flex; align-items: center; gap: .5rem; min-height: 38px; }
      .vpp__chip-text { flex: 1 1 auto; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .vpp__clear { border: 0; background: none; font-size: 1.15rem; line-height: 1; color: var(--txt3, #6c757d); cursor: pointer; }
      .vpp__clear:hover { color: var(--bs-danger, #dc3545); }
      .vpp__panel {
        position: absolute; z-index: 1056; inset-inline: 0; top: calc(100% + 4px);
        max-height: 260px; overflow-y: auto; margin: 0; padding: 4px 0; list-style: none;
        background: var(--bs-body-bg, #fff); border: 1px solid var(--bs-border-color, #dee2e6);
        border-radius: 8px; box-shadow: 0 8px 24px rgba(0, 0, 0, .12);
      }
      .vpp__opt { padding: 7px 12px; cursor: pointer; font-size: 13px; }
      .vpp__opt--active { background: var(--bs-tertiary-bg, #f1f3f5); }
      .vpp__meta { color: var(--txt3, #6c757d); font-size: 12px; margin-inline-start: 4px; }
      .vpp__state { padding: 10px 12px; color: var(--txt3, #6c757d); font-size: 12px; }
    `,
  ],
})
export class VoucherPartyPickerComponent {
  /** Optional type restriction (`type` query param). `null` searches every party kind. */
  readonly type = input<RelatedPartyTypeCode | null>(null);
  /** Pre-selected party (edit mode). */
  readonly value = input<VoucherParty | null>(null);
  readonly disabled = input(false);
  readonly invalid = input(false);
  readonly placeholder = input('ابحث بالاسم أو رقم الهاتف…');

  readonly partyChange = output<VoucherParty | null>();

  private readonly svc = inject(VouchersService);
  private readonly host = inject(ElementRef<HTMLElement>);

  protected readonly selected = signal<VoucherParty | null>(null);
  protected readonly term = signal('');
  protected readonly results = signal<VoucherParty[]>([]);
  protected readonly loading = signal(false);
  protected readonly open = signal(false);
  protected readonly activeIndex = signal(0);

  protected readonly display = formatVoucherParty;

  private readonly search$ = new Subject<{ term: string; type: RelatedPartyTypeCode | null }>();

  constructor() {
    effect(() => {
      const v = this.value();
      untracked(() => this.selected.set(v));
    });

    // A type change invalidates whatever was found for the previous type.
    effect(() => {
      const type = this.type();
      untracked(() => {
        this.results.set([]);
        if (this.open()) this.search$.next({ term: this.term(), type });
      });
    });

    this.search$
      .pipe(
        debounceTime(SEARCH_DEBOUNCE_MS),
        tap(() => this.loading.set(true)),
        switchMap(({ term, type }) =>
          this.svc.searchParties({ search: term, type }).pipe(catchError(() => of([] as VoucherParty[]))),
        ),
        takeUntilDestroyed(inject(DestroyRef)),
      )
      .subscribe((rows) => {
        this.results.set(rows);
        this.activeIndex.set(0);
        this.loading.set(false);
      });
  }

  protected onFocus(): void {
    this.open.set(true);
    this.search$.next({ term: this.term().trim(), type: this.type() });
  }

  protected onInput(value: string): void {
    this.term.set(value);
    this.open.set(true);
    this.search$.next({ term: value.trim(), type: this.type() });
  }

  protected onKeydown(event: KeyboardEvent): void {
    const rows = this.results();
    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault();
        this.activeIndex.update((i) => Math.min(i + 1, rows.length - 1));
        break;
      case 'ArrowUp':
        event.preventDefault();
        this.activeIndex.update((i) => Math.max(i - 1, 0));
        break;
      case 'Enter': {
        const hit = rows[this.activeIndex()];
        if (this.open() && hit) {
          event.preventDefault();
          this.pick(hit);
        }
        break;
      }
      case 'Escape':
        this.open.set(false);
        break;
    }
  }

  protected pick(party: VoucherParty): void {
    this.selected.set(party);
    this.open.set(false);
    this.partyChange.emit(party);
  }

  protected clear(): void {
    this.selected.set(null);
    this.term.set('');
    this.partyChange.emit(null);
  }

  @HostListener('document:mousedown', ['$event'])
  protected onDocumentClick(event: MouseEvent): void {
    if (!this.host.nativeElement.contains(event.target as Node)) this.open.set(false);
  }
}
