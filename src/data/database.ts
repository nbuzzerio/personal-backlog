import Dexie, { type Table } from 'dexie';
import { appConfig } from '../../config/app';
import type { Workout } from './model';

export class AppDatabase extends Dexie {
  workouts!: Table<Workout, string>;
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
    this.on('versionchange', () => this.close());
  }
}
