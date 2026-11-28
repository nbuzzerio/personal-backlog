import { z } from 'zod';
import type { Table } from 'dexie';
import { appConfig } from '../../config/app';
import type { AppDatabase } from './database';
import { markPending } from './sync-state';
import type { RecordKind } from './sync-protocol';
import {
  projectSchema,
  taskSchema,
  timestampSchema,
  workoutSchema,
  type Project,
  type Task,
  type Workout,
} from './model';

export const MAX_BACKUP_BYTES = 10 * 1024 * 1024;
const MAX_BACKUP_RECORDS = 20000;
const backupFields = z.strictObject({
  formatVersion: z.literal(1),
  appId: z.literal(appConfig.id),
  exportedAt: timestampSchema,
  records: z.array(workoutSchema).max(MAX_BACKUP_RECORDS),
});
const projectBackupFields = backupFields.extend({
  projects: z.array(projectSchema).max(MAX_BACKUP_RECORDS),
});
const backupSchema = z.discriminatedUnion('schemaVersion', [
  backupFields.extend({ schemaVersion: z.literal(2) }),
  projectBackupFields.extend({ schemaVersion: z.literal(3) }),
  projectBackupFields.extend({
    schemaVersion: z.literal(4),
    tasks: z.array(taskSchema).max(MAX_BACKUP_RECORDS),
  }),
]);
export type Backup = z.infer<typeof backupSchema>;

export function readDomainData(db: AppDatabase) {
  return db.transaction('r', [db.workouts, db.projects, db.tasks], () =>
    Promise.all([
      db.workouts.toArray(),
      db.projects.toArray(),
      db.tasks.toArray(),
    ]),
  );
}

export async function exportBackupChunks(db: AppDatabase): Promise<string[]> {
  return encodeBackupChunks(await readDomainData(db));
}

export function encodeBackupChunks([records, projects, tasks]: Awaited<
  ReturnType<typeof readDomainData>
>): string[] {
  const tasksByProject = new Map(projects.map(({ id }) => [id, [] as Task[]]));
  for (const task of tasks) {
    const group = tasksByProject.get(task.projectId);
    if (!group)
      throw new Error(`Task ${task.id} references a missing project.`);
    group.push(task);
  }
  const metadata = {
    formatVersion: 1,
    appId: appConfig.id,
    schemaVersion: 4,
    exportedAt: new Date().toISOString(),
  };
  const prefix = JSON.stringify(metadata).slice(0, -1);
  const entries = {
    records: [] as string[],
    projects: [] as string[],
    tasks: [] as string[],
  };
  type EntryKind = keyof typeof entries;
  const serialize = () =>
    `${prefix},"records":[${entries.records.join(',')}],"projects":[${entries.projects.join(',')}],"tasks":[${entries.tasks.join(',')}]}`;
  const encoder = new TextEncoder();
  const overhead = encoder.encode(serialize()).length;
  const chunks: string[] = [];
  let bytes = overhead;
  let count = 0;
  const flush = () => {
    chunks.push(serialize());
    for (const group of Object.values(entries)) group.length = 0;
    bytes = overhead;
    count = 0;
  };
  const encode = (record: Workout | Project | Task) => {
    const json = JSON.stringify(record);
    return { json, bytes: encoder.encode(json).length };
  };
  type Entry = ReturnType<typeof encode>;
  const entryBytes = (key: EntryKind, entry: Entry) =>
    entry.bytes + (entries[key].length ? 1 : 0);
  const fits = (key: EntryKind, entry: Entry) =>
    count < MAX_BACKUP_RECORDS &&
    bytes + entryBytes(key, entry) <= MAX_BACKUP_BYTES;
  const append = (key: EntryKind, entry: Entry) => {
    if (!fits(key, entry))
      throw new Error('A record exceeds the backup document limit');
    bytes += entryBytes(key, entry);
    count++;
    entries[key].push(entry.json);
  };
  for (const record of records) {
    const entry = encode(workoutSchema.parse(record));
    if (!fits('records', entry)) flush();
    append('records', entry);
  }
  for (const project of projects) {
    const parent = encode(projectSchema.parse(project));
    if (!fits('projects', parent)) flush();
    append('projects', parent);
    for (const task of tasksByProject.get(project.id) ?? []) {
      const entry = encode(taskSchema.parse(task));
      if (!fits('tasks', entry)) {
        flush();
        // Each part carries the project records its tasks refer to.
        append('projects', parent);
      }
      append('tasks', entry);
    }
  }
  if (count || !chunks.length) flush();
  return chunks;
}
// Compatibility convenience for callers that explicitly require one document.
export async function exportBackup(db: AppDatabase): Promise<string> {
  const chunks = await exportBackupChunks(db);
  if (chunks.length !== 1)
    throw new Error('Multiple backup parts required; use exportBackupChunks');
  return chunks[0];
}
export function parseBackup(json: string): Backup {
  if (new TextEncoder().encode(json).length > MAX_BACKUP_BYTES)
    throw new Error('Backup exceeds 10 MiB');
  const backup = backupSchema.parse(JSON.parse(json));
  const projects = 'projects' in backup ? backup.projects : [];
  const tasks = 'tasks' in backup ? backup.tasks : [];
  if (
    backup.records.length + projects.length + tasks.length >
    MAX_BACKUP_RECORDS
  )
    throw new Error('Backup exceeds 20,000 records');
  if (
    [backup.records, projects, tasks].some(
      (records) => new Set(records.map(({ id }) => id)).size !== records.length,
    )
  )
    throw new Error('Duplicate record IDs');
  const projectIds = new Set(projects.map(({ id }) => id));
  for (const task of tasks) {
    if (!projectIds.has(task.projectId))
      throw new Error(
        `Task ${task.id} references a project missing from this backup.`,
      );
  }
  return backup;
}
const sameWorkout = (a: Workout, b: Workout) =>
  a.title === b.title &&
  a.minutes === b.minutes &&
  a.createdAt === b.createdAt &&
  a.updatedAt === b.updatedAt &&
  a.deletedAt === b.deletedAt &&
  a.revision === b.revision;

const sameProject = (a: Project, b: Project) =>
  a.name === b.name &&
  a.createdAt === b.createdAt &&
  a.updatedAt === b.updatedAt &&
  a.archivedAt === b.archivedAt &&
  a.revision === b.revision;

const sameTask = (a: Task, b: Task) =>
  a.projectId === b.projectId &&
  a.title === b.title &&
  a.description === b.description &&
  a.type === b.type &&
  a.priority === b.priority &&
  a.status === b.status &&
  a.createdAt === b.createdAt &&
  a.updatedAt === b.updatedAt &&
  a.deletedAt === b.deletedAt &&
  a.revision === b.revision;

type RestoreResult = {
  inserted: number;
  updated: number;
  skipped: number;
  conflicts: string[];
};

async function merge<T extends { id: string }>(
  db: AppDatabase,
  kind: RecordKind,
  table: Table<T, string>,
  records: T[],
  sameRecord: (a: T, b: T) => boolean,
  result: RestoreResult,
) {
  for (const incoming of records) {
    const local = await table.get(incoming.id);
    if (!local) {
      await table.add(incoming);
      await markPending(db, kind, incoming.id);
      result.inserted++;
    } else if (sameRecord(local, incoming)) {
      result.skipped++;
    } else {
      // Local revisions and timestamps cannot establish ancestry.
      result.conflicts.push(incoming.id);
    }
  }
}

export async function restoreBackup(db: AppDatabase, json: string) {
  const backup = parseBackup(json); // Complete validation before opening the write transaction.
  return db.transaction(
    'rw',
    [db.workouts, db.projects, db.tasks, db.syncRows],
    async () => {
      const result: RestoreResult = {
        inserted: 0,
        updated: 0,
        skipped: 0,
        conflicts: [],
      };
      await merge(
        db,
        'workout',
        db.workouts,
        backup.records,
        sameWorkout,
        result,
      );
      if ('projects' in backup)
        await merge(
          db,
          'project',
          db.projects,
          backup.projects,
          sameProject,
          result,
        );
      if ('tasks' in backup)
        await merge(db, 'task', db.tasks, backup.tasks, sameTask, result);
      return result;
    },
  );
}
