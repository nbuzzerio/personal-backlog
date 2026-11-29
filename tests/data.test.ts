import Dexie from 'dexie';
import { afterEach, describe, expect, it } from 'vitest';
import { AppDatabase } from '../src/data/database';
import { ProjectRepository, WorkoutRepository } from '../src/data/repository';
import {
  exportBackup,
  exportBackupChunks,
  MAX_BACKUP_BYTES,
  parseBackup,
  restoreBackup,
} from '../src/data/backup';
import { appConfigSchema, appConfig } from '../config/app';

const databases: AppDatabase[] = [];
function setup() {
  const db = new AppDatabase(`test-${crypto.randomUUID()}`);
  databases.push(db);
  return {
    db,
    repo: new WorkoutRepository(db),
    projects: new ProjectRepository(db),
  };
}
afterEach(async () => {
  for (const db of databases.splice(0)) {
    db.close();
    await Dexie.delete(db.name);
  }
});
describe('local persistence', () => {
  it('persists UUID records across database close/reopen and keeps durable tombstones', async () => {
    const { db, repo } = setup();
    const record = await repo.create({ title: 'Walk', minutes: 20 });
    expect(record.id).toMatch(/^[0-9a-f-]{36}$/);
    db.close();
    await db.open();
    expect(await repo.list()).toEqual([record]);
    const updated = await repo.update(record.id, {
      title: 'Long walk',
      minutes: 30,
    });
    expect(updated.revision).toBe(2);
    expect(updated.updatedAt > record.updatedAt).toBe(true);
    await repo.delete(record.id);
    expect(await repo.list()).toEqual([]);
    expect((await repo.get(record.id))?.deletedAt).toBeTruthy();
    expect(JSON.parse(await exportBackup(db)).records).toHaveLength(1);
    await expect(
      repo.update(record.id, { title: 'No', minutes: 1 }),
    ).rejects.toThrow();
  });
  it('migrates a real v1 database', async () => {
    const { db, projects } = setup();
    const legacy = new Dexie(db.name);
    legacy.version(1).stores({ workouts: '&id, updatedAt' });
    const now = new Date().toISOString();
    await legacy.table('workouts').add({
      id: crypto.randomUUID(),
      title: 'Legacy',
      minutes: 10,
      createdAt: now,
      updatedAt: now,
    });
    legacy.close();
    await db.open();
    const row = (await db.workouts.toArray())[0];
    expect(row.revision).toBe(1);
    expect(row.deletedAt).toBeNull();
    await expect(projects.list()).resolves.toEqual([]);
  });
  it('adds the project store to v2 without changing live journal entries or tombstones', async () => {
    const { db, projects } = setup();
    const legacy = new Dexie(db.name);
    legacy.version(2).stores({ workouts: '&id, updatedAt, deletedAt' });
    const now = new Date().toISOString();
    const live = {
      id: crypto.randomUUID(),
      title: 'Morning walk',
      minutes: 15,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
      revision: 3,
    };
    const deleted = {
      ...live,
      id: crypto.randomUUID(),
      deletedAt: now,
      revision: 4,
    };
    await legacy.table('workouts').bulkAdd([live, deleted]);
    legacy.close();

    await projects.create('Website refresh');
    await expect(db.workouts.get(live.id)).resolves.toEqual(live);
    await expect(db.workouts.get(deleted.id)).resolves.toEqual(deleted);
  });
  it('serializes concurrent edits in a transaction', async () => {
    const { repo } = setup();
    const row = await repo.create({ title: 'Run', minutes: 20 });
    await Promise.all([
      repo.update(row.id, { title: 'A', minutes: 21 }),
      repo.update(row.id, { title: 'B', minutes: 22 }),
    ]);
    expect((await repo.get(row.id))?.revision).toBe(3);
  });
});
describe('projects', () => {
  it('keeps IDs and creation times stable through rename, archive and restore', async () => {
    const { db, projects } = setup();
    await expect(projects.create('  ')).rejects.toThrow('Enter a project name');
    await expect(projects.create('x'.repeat(121))).rejects.toThrow('120');
    const created = await projects.create(' Website refresh ');
    expect(created).toMatchObject({
      id: expect.stringMatching(/^[0-9a-f-]{36}$/),
      name: 'Website refresh',
      updatedAt: created.createdAt,
      archivedAt: null,
      revision: 1,
    });
    const [renamed, archived] = await Promise.all([
      projects.rename(created.id, 'Website relaunch'),
      projects.archive(created.id),
    ]);
    expect(renamed.updatedAt > created.updatedAt).toBe(true);
    expect(archived.updatedAt > renamed.updatedAt).toBe(true);
    expect(archived).toEqual({
      ...created,
      name: 'Website relaunch',
      updatedAt: archived.updatedAt,
      archivedAt: archived.updatedAt,
      revision: 3,
    });
    db.close();
    await db.open();
    await expect(projects.list()).resolves.toEqual([archived]);
    await expect(projects.archive(created.id)).resolves.toEqual(archived);

    const restored = await projects.restore(created.id);
    expect(restored.updatedAt > archived.updatedAt).toBe(true);
    expect(restored).toEqual({
      ...archived,
      updatedAt: restored.updatedAt,
      archivedAt: null,
      revision: 4,
    });
    await expect(projects.restore(created.id)).resolves.toEqual(restored);
    await expect(projects.rename(created.id, '  ')).rejects.toThrow();
    db.close();
    await db.open();
    await expect(projects.list()).resolves.toEqual([restored]);
  });
});
describe('backups', () => {
  it('imports schema-2 journal backups without changing existing projects', async () => {
    const { db, repo, projects } = setup();
    const project = await projects.create('Website refresh');
    const now = new Date().toISOString();
    const workout = {
      id: crypto.randomUUID(),
      title: 'Evening walk',
      minutes: 25,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
      revision: 1,
    };
    const tombstone = {
      ...workout,
      id: crypto.randomUUID(),
      deletedAt: now,
      revision: 2,
    };
    const legacy = JSON.stringify({
      formatVersion: 1,
      schemaVersion: 2,
      appId: appConfig.id,
      exportedAt: now,
      records: [workout, tombstone],
    });
    expect(parseBackup(legacy)).toEqual(JSON.parse(legacy));
    expect((await restoreBackup(db, legacy)).inserted).toBe(2);
    expect((await restoreBackup(db, legacy)).skipped).toBe(2);
    await expect(repo.list()).resolves.toEqual([workout]);
    await expect(repo.get(tombstone.id)).resolves.toEqual(tombstone);
    await expect(projects.list()).resolves.toEqual([project]);
  });
  it('round-trips active and archived projects and preserves conflicts when importing schema 3', async () => {
    const a = setup();
    const b = setup();
    const journal = await a.repo.create({ title: 'Evening walk', minutes: 25 });
    const active = await a.projects.create('Research $& café');
    const draft = await a.projects.create('Website relaunch');
    const archived = await a.projects.archive(draft.id);
    const json = await exportBackup(a.db);
    expect(parseBackup(json).schemaVersion).toBe(4);
    expect((await restoreBackup(b.db, json)).inserted).toBe(3);
    expect((await restoreBackup(b.db, json)).skipped).toBe(3);
    await expect(b.repo.get(journal.id)).resolves.toEqual(journal);
    await expect(b.projects.list()).resolves.toEqual(await a.projects.list());

    const locallyRestored = await b.projects.restore(archived.id);
    const locallyArchived = await b.projects.archive(active.id);
    const legacy = JSON.parse(json);
    delete legacy.tasks;
    legacy.schemaVersion = 3;
    const result = await restoreBackup(b.db, JSON.stringify(legacy));
    expect(result.conflicts).toEqual([active.id, archived.id].sort());
    await expect(b.db.projects.get(active.id)).resolves.toEqual(
      locallyArchived,
    );
    await expect(b.db.projects.get(archived.id)).resolves.toEqual(
      locallyRestored,
    );
  });
  it('rejects malformed project chronology and duplicates before writing either store', async () => {
    const a = setup();
    const b = setup();
    await a.repo.create({ title: 'Evening walk', minutes: 25 });
    const project = await a.projects.create('Website refresh');
    const backup = JSON.parse(await exportBackup(a.db));
    backup.projects.push(project);
    await expect(restoreBackup(b.db, JSON.stringify(backup))).rejects.toThrow(
      'Duplicate',
    );
    backup.projects.pop();
    backup.projects[0].archivedAt = '2000-01-01T00:00:00.000Z';
    await expect(restoreBackup(b.db, JSON.stringify(backup))).rejects.toThrow(
      'Invalid project chronology',
    );
    await expect(b.repo.list()).resolves.toEqual([]);
    await expect(b.projects.list()).resolves.toEqual([]);
  });
  it('restores and safely merges idempotently; older backups cannot resurrect deleted data', async () => {
    const a = setup();
    const b = setup();
    const row = await a.repo.create({ title: 'Yoga', minutes: 15 });
    const old = await exportBackup(a.db);
    expect((await restoreBackup(b.db, old)).inserted).toBe(1);
    expect((await restoreBackup(b.db, old)).skipped).toBe(1);
    await a.repo.update(row.id, { title: 'Yoga', minutes: 30 });
    expect(
      (await restoreBackup(b.db, await exportBackup(a.db))).conflicts,
    ).toEqual([row.id]);
    await b.repo.delete(row.id);
    expect((await restoreBackup(b.db, old)).conflicts).toEqual([row.id]);
    expect(await b.repo.list()).toEqual([]);
    expect(
      (await restoreBackup(a.db, await exportBackup(b.db))).conflicts,
    ).toEqual([row.id]);
  });
  it('keeps local records on equal-revision divergent edits and reports conflicts', async () => {
    const { db, repo } = setup();
    const row = await repo.create({ title: 'Run', minutes: 10 });
    const backup = JSON.parse(await exportBackup(db));
    backup.records[0].title = 'Diverged';
    expect((await restoreBackup(db, JSON.stringify(backup))).conflicts).toEqual(
      [row.id],
    );
    expect((await repo.get(row.id))?.title).toBe('Run');
  });
  it('rejects invalid imports before any write', async () => {
    const a = setup();
    const b = setup();
    await a.repo.create({ title: 'Run', minutes: 10 });
    const backup = JSON.parse(await exportBackup(a.db));
    backup.records.push({ ...backup.records[0], id: 'invalid' });
    await expect(restoreBackup(b.db, JSON.stringify(backup))).rejects.toThrow();
    expect(await b.repo.list()).toEqual([]);
    backup.records.pop();
    backup.appId = `${appConfig.id}-other`;
    expect(() => parseBackup(JSON.stringify(backup))).toThrow();
    backup.appId = appConfig.id;
    backup.formatVersion = 99;
    expect(() => parseBackup(JSON.stringify(backup))).toThrow();
    backup.formatVersion = 1;
    backup.records.push(backup.records[0]);
    expect(() => parseBackup(JSON.stringify(backup))).toThrow('Duplicate');
    expect(() => parseBackup('x'.repeat(10 * 1024 * 1024 + 1))).toThrow(
      '10 MiB',
    );
  });
});
describe('shared config', () => {
  it('uses the Backlog identity and rejects unsafe/mismatched deployment paths', () => {
    expect(appConfigSchema.parse(appConfig)).toEqual({
      id: 'backlog',
      displayName: 'Backlog',
      basePath: '/apps/backlog/',
      databaseName: 'personal-backlog',
      sync: { enabled: true },
    });
    for (const id of [
      '../x',
      'a/b',
      'A',
      '-app',
      'app--x',
      'x'.repeat(49),
      'app;id',
    ]) {
      expect(
        appConfigSchema.safeParse({
          ...appConfig,
          id,
          basePath: `/apps/${id}/`,
        }).success,
      ).toBe(false);
    }
    for (const basePath of [
      '/',
      '/apps/backlog',
      `/apps/${appConfig.id}-other/`,
      '//evil/',
      '/apps/backlog/../',
    ]) {
      expect(
        appConfigSchema.safeParse({ ...appConfig, basePath }).success,
      ).toBe(false);
    }
    expect(
      appConfigSchema.safeParse({ ...appConfig, sync: { enabled: false } })
        .success,
    ).toBe(true);
    expect(
      appConfigSchema.safeParse({ ...appConfig, sync: { enabled: 'true' } })
        .success,
    ).toBe(false);
  });
});

it('preserves independent revision-2 edits when importing revision-3 from another database', async () => {
  const a = setup(),
    b = setup();
  const original = await a.repo.create({ title: 'Original', minutes: 10 });
  await restoreBackup(b.db, await exportBackup(a.db));
  const local = await a.repo.update(original.id, {
    title: 'Unique local edit',
    minutes: 11,
  });
  await b.repo.update(original.id, { title: 'Remote edit one', minutes: 12 });
  await b.repo.update(original.id, { title: 'Remote edit two', minutes: 13 });
  const result = await restoreBackup(a.db, await exportBackup(b.db));
  expect(result).toEqual({
    inserted: 0,
    updated: 0,
    skipped: 0,
    conflicts: [original.id],
  });
  expect(await a.repo.get(original.id)).toEqual(local);
});
it.each(['x', '\u754c'])(
  'exports and restores all records in bounded chunks (%s)',
  async (character) => {
    const a = setup(),
      b = setup();
    const now = new Date().toISOString();
    const records = Array.from({ length: 40000 }, (_, i) => ({
      id: crypto.randomUUID(),
      title: character.repeat(120),
      minutes: 1,
      createdAt: now,
      updatedAt: now,
      deletedAt: i % 2 ? now : null,
      revision: 1,
    }));
    await a.db.workouts.bulkAdd(records);
    await a.projects.create(character.repeat(120));
    const chunks = await exportBackupChunks(a.db);
    expect(chunks.length).toBeGreaterThan(2);
    if (character === 'x')
      expect(parseBackup(chunks[0]).records.length).toBe(20000);
    else expect(parseBackup(chunks[0]).records.length).toBeLessThan(20000);
    for (const json of chunks) {
      expect(new TextEncoder().encode(json).length).toBeLessThanOrEqual(
        MAX_BACKUP_BYTES,
      );
      const backup = parseBackup(json);
      if (backup.schemaVersion !== 4) throw new Error('Expected schema 4');
      expect(
        backup.records.length + backup.projects.length + backup.tasks.length,
      ).toBeLessThanOrEqual(20000);
      const result = await restoreBackup(b.db, json);
      expect(result.conflicts).toEqual([]);
    }
    expect(await b.db.workouts.toArray()).toEqual(
      await a.db.workouts.toArray(),
    );
    await expect(b.projects.list()).resolves.toEqual(await a.projects.list());
    expect(
      (await exportBackupChunks(setup().db)).map(parseBackup)[0].records,
    ).toEqual([]);
  },
  30000,
);
