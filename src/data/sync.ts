import type { Workout } from './model';

// Contract only. No implementation, timers, fetch calls, or network side effects.
// See docs/sync-contract.md before implementing; local revision is NOT a server cursor.
export interface SyncAdapter {
  exchange(request: {
    appId: string;
    deviceId: string;
    cursor: string | null;
    changes: {
      operationId: string;
      baseServerVersion: string | null;
      record: Workout;
    }[];
  }): Promise<{
    cursor: string;
    acceptedOperationIds: string[];
    changes: { record: Workout; serverVersion: string }[];
    conflicts: {
      operationId: string;
      current: Workout;
      serverVersion: string;
    }[];
  }>;
}
