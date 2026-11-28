import type { AppDatabase } from './database';
import type { appConfig } from '../../config/app';
import type {
  DomainRecord,
  RecordKind,
  ServerSnapshot,
  SyncOperation,
} from './sync-protocol';

export type SyncState = {
  id: typeof appConfig.id;
  deviceId: string;
  principalId: string;
  spaceId: string;
  phase: 'initial' | 'recovery' | 'ready';
  cursor: string | null;
  hasMore: boolean;
  lastSuccessAt?: string;
};

export type Replica = {
  key: string;
  kind: RecordKind;
  recordId: string;
  serverVersion: string;
  deleted: boolean;
  updatedAt: string;
  value: DomainRecord | null;
  people: ServerSnapshot['people'];
};

export type SyncRow = {
  key: string;
  kind: RecordKind;
  recordId: string;
  dirty: 0 | 1;
  localChangeId?: string;
  remote?: Replica;
  attempt?: { operation: SyncOperation; desired: DomainRecord };
  conflict?: { token: string; reason: string; frozen?: ServerSnapshot | null };
  deferredParent?: string;
  resurrectionVersion?: string;
};

export type RecoveryCopy = {
  id: string;
  savedAt: string;
  reason: string;
  backupParts: string[];
  state: SyncState;
  localSyncRows: SyncRow[];
  remote: Replica[];
};

export const recordKey = (kind: RecordKind, id: string) => `${kind}:${id}`;

export function emptyRow(kind: RecordKind, recordId: string): SyncRow {
  return { key: recordKey(kind, recordId), kind, recordId, dirty: 0 };
}

// This runs inside the same IndexedDB transaction as the domain write.
export async function markPending(
  db: AppDatabase,
  kind: RecordKind,
  id: string,
) {
  const row =
    (await db.syncRows.get(recordKey(kind, id))) ?? emptyRow(kind, id);
  row.dirty = 1;
  row.localChangeId = crypto.randomUUID();
  if (
    !row.conflict &&
    (row.deferredParent || (row.remote && !row.remote.value))
  ) {
    row.conflict = {
      token: crypto.randomUUID(),
      reason: 'A shared record already uses this ID.',
    };
  }
  if (row.conflict) row.conflict.token = crypto.randomUUID();
  await db.syncRows.put(row);
}
