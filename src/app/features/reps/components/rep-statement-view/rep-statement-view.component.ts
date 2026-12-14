import {
  ChangeDetectionStrategy,
  Component,
  computed,
  input,
  output,
  signal,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { CurrencyArPipe } from '../../../../shared/pipes/currency-ar.pipe';
import { DateArPipe } from '../../../../shared/pipes/date-ar.pipe';
import {
  BadgeComponent,
  BadgeType,
} from '../../../../shared/components/badge/badge.component';
import { PaginationComponent } from '../../../../shared/components/pagination/pagination.component';
import { RepContractInstallmentsComponent } from '../rep-contract-installments/rep-contract-installments.component';
import { REP_STATUS_BADGE, REP_STATUS_LABELS } from '../../constants/rep-meta';
import {
  contractStatusBadge,
  contractStatusLabel,
} from '../../../contracts/constants/contract-status.const';
import {
  RepStatementContractRow,
  RepStatementContractsTotals,
  RepStatementRepresentative,
  RepStatementSummary,
  RepresentativeStatement,
} from '../../models/rep.model';

/**
 * Presentational account-statement view shared by the admin modal
 * (`statement(id)`) and the representative's own page (`myStatement`).
 * Pure inputs/outputs — it never talks to a service, so both hosts stay
 * in control of fetching/paging and there's a single rendering to maintain.
 *
 * The contracts table is wide (19 columns): it scrolls horizontally inside
 * its own frame, and its totals row comes ready-made from the server (all
 * matching contracts, cancelled excluded). A multi-product contract can be
 * expanded to show its installment schedule.
 */
@Component({
  selector: 'app-rep-statement-view',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    CurrencyArPipe,
    DateArPipe,
    BadgeComponent,
    PaginationComponent,
    RepContractInstallmentsComponent,
  ],
  templateUrl: './rep-statement-view.component.html',
  styleUrl: './rep-statement-view.component.scss',
})
export class RepStatementViewComponent {
  readonly statement = input<RepresentativeStatement | null>(null);
  readonly loading = input<boolean>(false);
  readonly pageIndex = input<number>(1);
  readonly pageSize = input<number>(10);
  readonly search = input<string>('');
  /**
   * Client names link to the client's account statement. Hosts enable it
   * only when the viewer may open client accounts (`clients.view`).
   */
  readonly canOpenClient = input<boolean>(false);

  readonly pageChange = output<number>();
  readonly pageSizeChange = output<number>();
  readonly searchChange = output<string>();

  protected readonly rep = computed<RepStatementRepresentative | null>(
    () => this.statement()?.representative ?? null,
  );
  protected readonly summary = computed<RepStatementSummary | null>(
    () => this.statement()?.summary ?? null,
  );
  protected readonly contracts = computed<RepStatementContractRow[]>(
    () => this.statement()?.contracts?.data ?? [],
  );
  protected readonly totals = computed<RepStatementContractsTotals | null>(
    () => this.statement()?.totals ?? null,
  );
  protected readonly count = computed(
    () => this.statement()?.contracts?.count ?? 0,
  );
  protected readonly totalPages = computed(
    () => this.statement()?.contracts?.totalPages ?? 0,
  );

  /** "الإدارة" (id 0) owns no commission, so its commission fields are hidden. */
  protected readonly isManagement = computed(() => this.rep()?.id === 0);

  /** Table columns — drives the empty-state colspan. */
  protected readonly columnCount = computed(() => (this.isManagement() ? 16 : 19));

  /** Contracts whose installment schedule is expanded. */
  protected readonly expanded = signal<ReadonlySet<number>>(new Set());

  /** Several products on one contract — its schedule is offered inline. */
  protected isMultiProduct(c: RepStatementContractRow): boolean {
    if (c.itemsCount !== undefined) return c.itemsCount > 1;
    return (c.productName ?? '').includes('، ');
  }

  protected isExpanded(c: RepStatementContractRow): boolean {
    return this.expanded().has(c.contractId);
  }

  protected toggle(c: RepStatementContractRow): void {
    this.expanded.update((set) => {
      const next = new Set(set);
      next.has(c.contractId) ? next.delete(c.contractId) : next.add(c.contractId);
      return next;
    });
  }

  protected readonly contractStatusLabel = contractStatusLabel;
  protected readonly contractBadge = contractStatusBadge;

  protected statusLabel(s: string): string {
    return REP_STATUS_LABELS[s as keyof typeof REP_STATUS_LABELS] ?? s;
  }
  protected statusBadge(s: string): BadgeType {
    return REP_STATUS_BADGE[s as keyof typeof REP_STATUS_BADGE] ?? 'info';
  }

  protected isCancelled(c: RepStatementContractRow): boolean {
    return c.status === 'Cancelled';
  }
}
