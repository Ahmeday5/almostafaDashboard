import { Signal, inject, signal } from '@angular/core';
import { AuthService } from '../../core/services/auth.service';
import { StorageService } from '../../core/services/storage.service';

const STORAGE_PREFIX = 'pinned';

/** A per-user set of pinned row ids, persisted across sessions on this device. */
export interface PinnedIds {
  readonly ids: Signal<ReadonlySet<number>>;
  /** Pins or unpins `id`; returns the new state. */
  toggle(id: number): boolean;
  /** Drops ids that no longer exist (e.g. deleted rows). */
  prune(existingIds: Iterable<number>): void;
}

/**
 * Pinned rows for a list, scoped by `scope` (e.g. `'sub-accounts'`) and by
 * the signed-in user, so two users sharing a browser keep separate pins.
 * Must be called in an injection context (field initializer / constructor);
 * the owning page is destroyed on logout, so the user is resolved once.
 */
export function injectPinnedIds(scope: string): PinnedIds {
  const storage = inject(StorageService);
  const userId = inject(AuthService).currentUser()?.id ?? 'anon';
  const key = `${STORAGE_PREFIX}:${scope}:${userId}`;

  const ids = signal<ReadonlySet<number>>(new Set(storage.getJson<number[]>(key) ?? []));

  const write = (next: ReadonlySet<number>): void => {
    ids.set(next);
    storage.setJson(key, [...next]);
  };

  return {
    ids: ids.asReadonly(),
    toggle(id) {
      const next = new Set(ids());
      const pinned = !next.delete(id);
      if (pinned) next.add(id);
      write(next);
      return pinned;
    },
    prune(existingIds) {
      const existing = new Set(existingIds);
      const kept = [...ids()].filter((id) => existing.has(id));
      if (kept.length !== ids().size) write(new Set(kept));
    },
  };
}
