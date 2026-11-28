import type { Table } from 'dexie';
import { appConfig } from '../../config/app';
import { encodeBackupChunks, readDomainData } from './backup';
import type { AppDatabase } from './database';
import {
  emptyRow,
  recordKey,
  type RecoveryCopy,
  type Replica,
  type SyncRow,
  type SyncState,
} from './sync-state';
import {
  sameRecord,
  type DomainRecord,
  type ExchangePage,
  type RecordKind,
  type ServerSnapshot,
  type SyncOperation,
} from './sync-protocol';

const kinds = ['project', 'workout', 'task'] as const;
const logicallyDeleted = (record: DomainRecord) =>
  'deletedAt' in record && record.deletedAt !== null;
const newer = (candidate: string, previous?: string) =>
  Number(candidate) > Number(previous ?? 0);

function tombstone(record: DomainRecord, timestamp: string): DomainRecord {
  if (logicallyDeleted(record) || ('archivedAt' in record && record.archivedAt))
    return record;
  const updatedAt = new Date(
    Math.max(Date.parse(timestamp), Date.parse(record.updatedAt) + 1),
  ).toISOString();
  const revision = Math.min(Number.MAX_SAFE_INTEGER, record.revision + 1);
  return 'archivedAt' in record
    ? { ...record, updatedAt, revision, archivedAt: updatedAt }
    : { ...record, updatedAt, revision, deletedAt: updatedAt };
}

function replica(snapshot: ServerSnapshot, previous?: Replica): Replica {
  const { kind, recordId, serverVersion, deleted, updatedAt, people } =
    snapshot;
  const value =
    deleted && previous?.value
      ? tombstone(previous.value, updatedAt)
      : snapshot.value;
  return {
    key: recordKey(kind, recordId),
    kind,
    recordId,
    serverVersion,
    deleted,
    updatedAt,
    people,
    value,
  };
}

function flag(row: SyncRow, reason: string, frozen?: ServerSnapshot | null) {
  row.conflict = { token: crypto.randomUUID(), reason, frozen };
}

function prepareOperation(row: SyncRow, value: DomainRecord): SyncOperation {
  const { kind, recordId, remote } = row;
  const identity = {
    kind,
    recordId,
    operationId: crypto.randomUUID(),
    baseServerVersion: remote?.serverVersion ?? null,
  };
  // Persist the full logical tombstone before PSS drops its value. This retains
  // the task's project and any edits made before an offline deletion.
  if (
    logicallyDeleted(value) &&
    remote &&
    !remote.deleted &&
    sameRecord(value, remote.value)
  )
    return { ...identity, type: 'delete' };
  return {
    ...identity,
    type: 'put',
    schemaVersion: 1,
    value,
    people: remote?.people ?? [],
    resurrect:
      !!remote?.deleted && row.resurrectionVersion === remote.serverVersion,
  };
}

export class SyncStore {
  constructor(readonly db: AppDatabase) {}

  private table(kind: RecordKind): Table<DomainRecord, string> {
    return {
      project: this.db.projects,
      task: this.db.tasks,
      workout: this.db.workouts,
    }[kind];
  }

  private local(row: SyncRow) {
    return this.table(row.kind).get(row.recordId);
  }

  private write<T>(work: () => Promise<T>) {
    const { db } = this;
    return db.transaction(
      'rw',
      [
        db.projects,
        db.tasks,
        db.workouts,
        db.syncState,
        db.syncRows,
        db.syncStage,
        db.syncRecovery,
      ],
      work,
    );
  }

  state() {
    return this.db.syncState.get(appConfig.id);
  }

  async begin(principalId: string, spaceId: string) {
    return this.db.transaction('rw', this.db.syncState, async () => {
      const current = await this.state();
      if (current) {
        if (current.principalId !== principalId || current.spaceId !== spaceId)
          throw new Error(
            'Backlog is already connected to a different PSS owner or space.',
          );
        return;
      }
      await this.db.syncState.add({
        id: appConfig.id,
        principalId,
        spaceId,
        deviceId: crypto.randomUUID(),
        phase: 'initial',
        cursor: null,
        hasMore: false,
      });
    });
  }

  async status() {
    const { db } = this;
    return db.transaction(
      'r',
      [db.syncState, db.syncRows, db.projects, db.tasks, db.workouts],
      async () => {
        const [state, dirty, conflicts, deferred] = await Promise.all([
          this.state(),
          db.syncRows.where('dirty').equals(1).count(),
          db.syncRows.orderBy('conflict.token').toArray(),
          db.syncRows.orderBy('deferredParent').count(),
        ]);
        return {
          state,
          dirty,
          deferred,
          conflicts: await Promise.all(
            conflicts.map(async (row) => ({
              ...row,
              local: await this.local(row),
            })),
          ),
        };
      },
    );
  }

  private async backup(
    state: SyncState,
    reason: string,
    rows: SyncRow[],
    remote: Replica[],
  ) {
    const copy: RecoveryCopy = {
      id: crypto.randomUUID(),
      savedAt: new Date().toISOString(),
      reason,
      state,
      backupParts: encodeBackupChunks(await readDomainData(this.db)),
      localSyncRows: rows,
      remote,
    };
    await this.db.syncRecovery.add(copy);
  }

  async restartSnapshot(state: SyncState) {
    await this.write(async () => {
      if (state.phase === 'ready')
        await this.backup(
          state,
          'Before cursor recovery',
          await this.db.syncRows.toArray(),
          [],
        );
      await this.db.syncStage.clear();
      await this.db.syncState.put({
        ...state,
        phase: state.phase === 'initial' ? 'initial' : 'recovery',
        cursor: null,
        hasMore: false,
      });
    });
  }

  private async install(row: SyncRow, value: DomainRecord | null) {
    delete row.deferredParent;
    if (!value) return;
    if (
      'projectId' in value &&
      !(await this.db.projects.get(value.projectId))
    ) {
      row.deferredParent = value.projectId;
      return;
    }
    await this.table(row.kind).put(value);
  }

  private async retryDeferredTasks() {
    for (const row of await this.db.syncRows
      .orderBy('deferredParent')
      .toArray()) {
      if (
        !row.dirty &&
        !row.conflict &&
        (await this.db.projects.get(row.deferredParent!))
      ) {
        await this.install(row, row.remote?.value ?? null);
        await this.db.syncRows.put(row);
      }
    }
  }

  private async reconcile(state: SyncState) {
    const [rows, staged] = await Promise.all([
      this.db.syncRows.toArray(),
      this.db.syncStage.toArray(),
    ]);
    await this.backup(
      state,
      `Before ${state.phase} reconciliation`,
      rows,
      staged,
    );
    const localRows = new Map(rows.map((row) => [row.key, row]));
    const remoteRows = new Map(staged.map((record) => [record.key, record]));
    for (const kind of kinds) {
      const localRecords = new Map(
        (await this.table(kind).toArray()).map((value) => [value.id, value]),
      );
      const ids = new Set([
        ...localRecords.keys(),
        ...rows.filter((row) => row.kind === kind).map((row) => row.recordId),
        ...staged
          .filter((record) => record.kind === kind)
          .map((record) => record.recordId),
      ]);
      for (const id of ids) {
        const key = recordKey(kind, id);
        const row = localRows.get(key) ?? emptyRow(kind, id);
        const local = localRecords.get(id) ?? null;
        const remote = remoteRows.get(key);
        const prior = row.remote;
        row.remote = remote;
        delete row.resurrectionVersion;
        if (
          row.conflict ||
          row.attempt ||
          (local && remote && !sameRecord(local, remote.value)) ||
          (state.phase === 'recovery' && (row.dirty || (prior && !remote)))
        ) {
          flag(
            row,
            state.phase === 'initial'
              ? 'This ID already has a different shared record.'
              : 'Review this record against the rebuilt server history.',
          );
        } else if (remote) {
          row.dirty =
            local && logicallyDeleted(local) && !remote.deleted ? 1 : 0;
          await this.install(row, remote.value);
        } else {
          row.dirty = local ? 1 : 0;
          delete row.deferredParent;
        }
        await this.db.syncRows.put(row);
      }
    }
    await this.db.syncStage.clear();
  }

  async stage(state: SyncState, page: ExchangePage) {
    await this.write(async () => {
      for (const snapshot of page.changes) {
        const previous = await this.db.syncStage.get(
          recordKey(snapshot.kind, snapshot.recordId),
        );
        if (newer(snapshot.serverVersion, previous?.serverVersion))
          await this.db.syncStage.put(replica(snapshot, previous));
      }
      if (!page.hasMore) await this.reconcile(state);
      await this.db.syncState.put({
        ...state,
        cursor: page.cursor,
        hasMore: page.hasMore,
        phase: page.hasMore ? state.phase : 'ready',
      });
    });
  }

  async batch(): Promise<SyncOperation[]> {
    return this.write(async () => {
      const pending = await this.db.syncRows.where('dirty').equals(1).toArray();
      const operations: SyncOperation[] = [];
      for (const row of pending) {
        if (operations.length === 32) break;
        if (row.conflict) continue;
        if (row.attempt) {
          operations.push(row.attempt.operation);
          continue;
        }
        const local = await this.local(row);
        if (!local) throw new Error('A pending Backlog record is missing.');
        if ('projectId' in local) {
          const parent = await this.db.syncRows.get(
            recordKey('project', local.projectId),
          );
          if (!parent?.remote?.value || parent.conflict) continue;
        }
        if (
          row.remote?.deleted &&
          row.resurrectionVersion !== row.remote.serverVersion
        ) {
          flag(
            row,
            'The shared record was deleted. Review it before restoring.',
          );
          await this.db.syncRows.put(row);
          continue;
        }
        const operation = prepareOperation(row, local);
        row.attempt = { operation, desired: local };
        await this.db.syncRows.put(row);
        operations.push(operation);
      }
      return operations;
    });
  }

  private async acknowledge(row: SyncRow, version: string) {
    const attempt = row.attempt!;
    const { operation, desired } = attempt;
    const local = (await this.local(row)) ?? null;
    row.dirty = sameRecord(local, desired) ? 0 : 1;
    if (newer(version, row.remote?.serverVersion)) {
      const deleted = operation.type === 'delete';
      row.remote = {
        key: row.key,
        kind: row.kind,
        recordId: row.recordId,
        serverVersion: version,
        updatedAt: desired.updatedAt,
        value: desired,
        deleted,
        people: deleted ? (row.remote?.people ?? []) : operation.people,
      };
      if (!deleted && logicallyDeleted(desired)) row.dirty = 1;
    } else if (row.dirty && !sameRecord(local, row.remote!.value)) {
      flag(row, 'This record changed on both devices.');
    } else {
      row.dirty =
        local &&
        logicallyDeleted(local) &&
        !row.remote!.deleted &&
        sameRecord(local, row.remote!.value)
          ? 1
          : 0;
      await this.install(row, row.remote!.value);
    }
    delete row.attempt;
    delete row.resurrectionVersion;
  }

  private async applySnapshot(snapshot: ServerSnapshot) {
    const key = recordKey(snapshot.kind, snapshot.recordId);
    const row =
      (await this.db.syncRows.get(key)) ??
      emptyRow(snapshot.kind, snapshot.recordId);
    if (!newer(snapshot.serverVersion, row.remote?.serverVersion)) return;
    const remote = replica(snapshot, row.remote);
    row.remote = remote;
    if (row.conflict) row.conflict.token = crypto.randomUUID();
    else if (!row.attempt) {
      const local = (await this.local(row)) ?? null;
      if (row.dirty && !sameRecord(local, remote.value)) {
        flag(row, 'This record changed on both devices.');
      } else {
        row.dirty =
          row.dirty && local && logicallyDeleted(local) && !remote.deleted
            ? 1
            : 0;
        await this.install(row, remote.value);
      }
    }
    await this.db.syncRows.put(row);
  }

  async apply(
    state: SyncState,
    page: ExchangePage,
    operations: SyncOperation[],
  ) {
    await this.write(async () => {
      for (const [index, result] of page.results.entries()) {
        const op = operations[index];
        const row = await this.db.syncRows.get(recordKey(op.kind, op.recordId));
        if (row?.attempt?.operation.operationId !== op.operationId)
          throw new Error('A pending Backlog operation changed during sync.');
        if (result.status === 'accepted')
          await this.acknowledge(row, result.serverVersion);
        else if (result.status === 'conflict')
          flag(
            row,
            'PSS has a different version of this record.',
            result.current,
          );
        else flag(row, `PSS rejected this operation (${result.code}).`);
        await this.db.syncRows.put(row);
      }
      for (const snapshot of page.changes) await this.applySnapshot(snapshot);
      await this.retryDeferredTasks();
      // Persist confirmation with the final page, under the engine's lock.
      const caughtUp = !state.hasMore && !page.hasMore && !operations.length;
      await this.db.syncState.put({
        ...state,
        cursor: page.cursor,
        hasMore: page.hasMore,
        lastSuccessAt: caughtUp
          ? new Date().toISOString()
          : state.lastSuccessAt,
      });
    });
  }

  async resolve(key: string, token: string, choice: 'local' | 'server') {
    await this.write(async () => {
      const [state, row] = await Promise.all([
        this.state(),
        this.db.syncRows.get(key),
      ]);
      if (
        state?.phase !== 'ready' ||
        state.hasMore ||
        !row?.conflict ||
        row.conflict.token !== token
      )
        throw new Error(
          'The sync comparison changed. Review it again after downloading shared changes.',
        );
      const { remote, conflict } = row;
      if (
        conflict.frozen &&
        newer(conflict.frozen.serverVersion, remote?.serverVersion)
      )
        throw new Error(
          'Download the latest shared record before resolving this conflict.',
        );
      const local = await this.local(row);
      if (choice === 'local' && !local)
        throw new Error('There is no local record to share.');
      const serverValue =
        remote?.value ??
        (local
          ? tombstone(local, remote?.updatedAt ?? new Date().toISOString())
          : null);
      if (
        choice === 'server' &&
        serverValue &&
        'projectId' in serverValue &&
        !(await this.db.projects.get(serverValue.projectId))
      )
        throw new Error(
          'Download the shared project before accepting this task.',
        );
      await this.backup(
        state,
        `Before conflict resolution for ${key}`,
        [row],
        remote ? [remote] : [],
      );
      delete row.attempt;
      delete row.conflict;
      delete row.resurrectionVersion;
      if (choice === 'server') {
        await this.install(row, serverValue);
        row.dirty = 0;
      } else {
        delete row.deferredParent;
        row.dirty = local && logicallyDeleted(local) && remote?.deleted ? 0 : 1;
        if (row.dirty && remote?.deleted)
          row.resurrectionVersion = remote.serverVersion;
      }
      await this.db.syncRows.put(row);
    });
  }
}
