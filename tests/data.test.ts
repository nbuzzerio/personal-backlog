import Dexie from 'dexie';
import { afterEach, describe, expect, it } from 'vitest';
import { AppDatabase } from '../src/data/database';
import { WorkoutRepository } from '../src/data/repository';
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
  return { db, repo: new WorkoutRepository(db) };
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
    const { db } = setup();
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
describe('backups', () => {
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
      sync: { enabled: false },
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
      appConfigSchema.safeParse({ ...appConfig, sync: { enabled: true } })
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
    const records = Array.from({ length: 40001 }, (_, i) => ({
      id: crypto.randomUUID(),
      title: character.repeat(120),
      minutes: 1,
      createdAt: now,
      updatedAt: now,
      deletedAt: i % 2 ? now : null,
      revision: 1,
    }));
    await a.db.workouts.bulkAdd(records);
    const chunks = await exportBackupChunks(a.db);
    expect(chunks.length).toBeGreaterThan(2);
    if (character === 'x')
      expect(parseBackup(chunks[0]).records.length).toBe(20000);
    else expect(parseBackup(chunks[0]).records.length).toBeLessThan(20000);
    for (const json of chunks) {
      expect(new TextEncoder().encode(json).length).toBeLessThanOrEqual(
        MAX_BACKUP_BYTES,
      );
      expect(parseBackup(json).records.length).toBeLessThanOrEqual(20000);
      const result = await restoreBackup(b.db, json);
      expect(result.conflicts).toEqual([]);
    }
    expect(await b.db.workouts.toArray()).toEqual(
      await a.db.workouts.toArray(),
    );
    expect(
      (await exportBackupChunks(setup().db)).map(parseBackup)[0].records,
    ).toEqual([]);
  },
  30000,
);
