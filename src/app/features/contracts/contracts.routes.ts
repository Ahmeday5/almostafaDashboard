import { Routes } from '@angular/router';

export const contractsRoutes: Routes = [
  {
    path: '',
    loadComponent: () =>
      import('./pages/contracts-list/contracts-list.component').then((m) => m.ContractsListComponent),
  },
  {
    // Stock contract — create, and edit via `?editId=`.
    path: 'new',
    loadComponent: () =>
      import('../customers/pages/contract-new/contract-new.component').then((m) => m.ContractNewComponent),
  },
];
