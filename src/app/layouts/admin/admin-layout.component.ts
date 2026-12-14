import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { Location } from '@angular/common';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterOutlet } from '@angular/router';
import { filter, map } from 'rxjs';
import { TopbarComponent } from './topbar/topbar.component';
import { SidebarComponent } from './sidebar/sidebar.component';
import { ConfirmDialogComponent } from '../../shared/components/confirm-dialog/confirm-dialog.component';
import { LayoutService } from '../../core/services/layout.service';
import { ImpersonationBannerComponent } from './impersonation-banner/impersonation-banner.component';

const HOME_URL = '/dashboard';

/** Path part of a router URL, without query string or fragment. */
function pathOf(url: string): string {
  return url.split(/[?#]/)[0].replace(/\/+$/, '') || '/';
}

@Component({
  selector: 'app-admin-layout',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterOutlet, TopbarComponent, SidebarComponent, ConfirmDialogComponent, ImpersonationBannerComponent],
  templateUrl: './admin-layout.component.html',
  styleUrl: './admin-layout.component.scss',
})
export class AdminLayoutComponent {
  protected readonly layout = inject(LayoutService);
  private readonly router = inject(Router);
  private readonly location = inject(Location);

  /** In-app navigations so far; `1` means the page was opened directly. */
  private navigations = 0;

  private readonly path = toSignal(
    this.router.events.pipe(
      filter((e): e is NavigationEnd => e instanceof NavigationEnd),
      map((e) => pathOf(e.urlAfterRedirects)),
    ),
    { initialValue: pathOf(this.router.url) },
  );

  protected readonly showBack = computed(() => this.path() !== HOME_URL);

  constructor() {
    this.router.events
      .pipe(
        filter((e) => e instanceof NavigationEnd),
        takeUntilDestroyed(),
      )
      .subscribe(() => this.navigations++);
  }

  /** Browser back when there is in-app history, else up one URL segment. */
  protected goBack(): void {
    if (this.navigations > 1) {
      this.location.back();
      return;
    }
    const segments = this.path().split('/').filter(Boolean);
    const parent = segments.length > 1 ? `/${segments.slice(0, -1).join('/')}` : HOME_URL;
    this.router.navigateByUrl(parent);
  }
}
