import { z } from 'zod';
import { appConfig } from '../../config/app';
import type { AppDatabase } from './database';
import { SyncServiceError } from './pss-api';
import {
  parseExchangePage,
  type ExchangeRequest,
  type SyncTransport,
} from './sync-protocol';
import { SyncStore } from './sync-store';

export { SyncServiceError } from './pss-api';
export { createPssTransport } from './sync-protocol';
export type { ExchangeRequest, SyncTransport } from './sync-protocol';

export type SyncCoordinator = <T>(
  name: string,
  work: () => Promise<T>,
  signal?: AbortSignal,
) => Promise<T>;

const browserCoordinator: SyncCoordinator = async (name, work, signal) => {
  if (!globalThis.navigator?.locks)
    throw new Error(
      'Backlog sync requires Web Locks. Local data is available.',
    );
  return navigator.locks.request(name, { signal }, work);
};
const id = z.uuid();
const maxExchanges = 12;

// This engine is explicitly invoked by its caller. The local app can operate
// without a selected PSS space, an authenticated session or network access.
export class SyncEngine {
  private readonly store: SyncStore;

  constructor(
    db: AppDatabase,
    private readonly coordinate = browserCoordinator,
  ) {
    this.store = new SyncStore(db);
  }

  private locked<T>(work: () => Promise<T>, signal?: AbortSignal) {
    return this.coordinate(`${this.store.db.name}:pss-v1`, work, signal);
  }

  connect(
    binding: { principalId: string; spaceId: string },
    signal?: AbortSignal,
  ) {
    const principalId = id.parse(binding.principalId);
    const spaceId = id.parse(binding.spaceId);
    return this.locked(() => {
      signal?.throwIfAborted();
      return this.store.begin(principalId, spaceId);
    }, signal);
  }

  status() {
    return this.store.status();
  }

  recoveryCopies() {
    return this.store.db.syncRecovery.toArray();
  }

  resolveConflict(key: string, token: string, choice: 'local' | 'server') {
    return this.locked(() => this.store.resolve(key, token, choice));
  }

  async run(
    transport: SyncTransport,
    signal?: AbortSignal,
  ): Promise<{ needsAnotherPass: boolean }> {
    return this.locked(async () => {
      for (let i = 0; i < maxExchanges; i++) {
        signal?.throwIfAborted();
        const state = await this.store.state();
        if (!state) return { needsAnotherPass: false };
        if (state.principalId !== transport.principalId)
          throw new Error(
            'The current PSS session belongs to a different owner. Local records are available.',
          );
        const staging = state.phase !== 'ready';
        // Finish the fixed-ceiling page chain before dispatching any new writes.
        const changes =
          staging || state.hasMore ? [] : await this.store.batch();
        const request: ExchangeRequest = {
          protocolVersion: 1,
          appId: appConfig.id,
          deviceId: state.deviceId,
          spaceId: state.spaceId,
          cursor: state.cursor,
          limit: 25,
          changes,
        };
        signal?.throwIfAborted();
        let raw: unknown;
        try {
          raw = await transport.exchange(request, signal);
        } catch (error) {
          signal?.throwIfAborted();
          if (
            state.cursor !== null &&
            error instanceof SyncServiceError &&
            error.status === 409 &&
            error.code === 'CURSOR_RESET_REQUIRED'
          ) {
            await this.store.restartSnapshot(state);
            continue;
          }
          throw error;
        }
        signal?.throwIfAborted();
        const page = parseExchangePage(raw, request);
        if (staging) await this.store.stage(state, page);
        else await this.store.apply(state, page, changes);
        // After a write or continuation, check from the completed ceiling.
        if (!staging && !state.hasMore && !page.hasMore && !changes.length)
          return { needsAnotherPass: false };
      }
      return { needsAnotherPass: true };
    }, signal);
  }
}
