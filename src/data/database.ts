import Dexie, { type Table } from 'dexie';
import { appConfig } from '../../config/app';
import type { Project, Task, Workout } from './model';
import type { RecoveryCopy, Replica, SyncRow, SyncState } from './sync-state';

export class AppDatabase extends Dexie {
  workouts!: Table<Workout, string>;
  projects!: Table<Project, string>;
  tasks!: Table<Task, string>;
  syncState!: Table<SyncState, string>;
  syncRows!: Table<SyncRow, string>;
  syncStage!: Table<Replica, string>;
  syncRecovery!: Table<RecoveryCopy, string>;
  constructor(name = appConfig.databaseName) {
    super(name);
    this.version(1).stores({ workouts: '&id, updatedAt' });
    // v1 records predate revisions and tombstones. Upgrade in one IDB transaction.
    this.version(2)
      .stores({ workouts: '&id, updatedAt, deletedAt' })
      .upgrade(async (transaction) => {
        await transaction
          .table('workouts')
          .toCollection()
          .modify((record) => {
            record.revision ??= 1;
            record.deletedAt ??= null;
          });
      });
    this.version(3).stores({ projects: '&id' });
    this.version(4).stores({ tasks: '&id' });
    // The original stores and primary keys are unchanged.
    this.version(5).stores({
      syncState: '&id',
      syncRows: '&key, dirty, deferredParent, conflict.token',
      syncStage: '&key',
      syncRecovery: '&id',
    });
    this.on('versionchange', () => this.close());
  }
}
