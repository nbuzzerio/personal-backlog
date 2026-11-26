import Dexie from 'dexie';
import { afterEach, describe, expect, it } from 'vitest';
import {
  exportBackup,
  exportBackupChunks,
  MAX_BACKUP_BYTES,
  parseBackup,
  restoreBackup,
} from '../src/data/backup';
import { AppDatabase } from '../src/data/database';
import {
  ProjectRepository,
  TaskRepository,
  WorkoutRepository,
} from '../src/data/repository';

const databases: AppDatabase[] = [];
function setup() {
  const db = new AppDatabase(`test-${crypto.randomUUID()}`);
  databases.push(db);
  return {
    db,
    projects: new ProjectRepository(db),
    tasks: new TaskRepository(db),
  };
}

afterEach(async () => {
  for (const db of databases.splice(0)) {
    db.close();
    await Dexie.delete(db.name);
  }
});

describe('task persistence', () => {
  it('upgrades an existing v3 database and can capture tasks for existing projects', async () => {
    const { db, projects, tasks } = setup();
    const legacy = new Dexie(db.name);
    legacy
      .version(3)
      .stores({ workouts: '&id, updatedAt, deletedAt', projects: '&id' });
    const now = new Date().toISOString();
    const project = {
      id: crypto.randomUUID(),
      name: 'Website refresh',
      createdAt: now,
      updatedAt: now,
      archivedAt: null,
      revision: 1,
    };
    await legacy.table('projects').add(project);
    legacy.close();

    await expect(tasks.list()).resolves.toEqual([]);
    const task = await tasks.create({
      projectId: project.id,
      title: ' Review header ',
    });
    expect(task).toMatchObject({
      id: expect.stringMatching(/^[0-9a-f-]{36}$/),
      projectId: project.id,
      title: 'Review header',
      description: '',
      type: 'Feature',
      priority: 'Medium',
      status: 'To Do',
      updatedAt: task.createdAt,
    });
    db.close();
    await db.open();
    await expect(projects.list()).resolves.toEqual([project]);
    await expect(tasks.list()).resolves.toEqual([task]);
  });

  it('keeps identity and creation time across concurrent edits, moves, archive and restore', async () => {
    const { db, projects, tasks } = setup();
    const website = await projects.create('Website refresh');
    const release = await projects.create('Release prep');
    const task = await tasks.create({
      projectId: website.id,
      title: 'Review header',
    });
    const details = {
      title: 'Fix header',
      description: 'Menu wraps.\nCheck narrow screens.',
      type: 'Bug',
      priority: 'High',
    } as const;
    const [edited, started] = await Promise.all([
      tasks.update(task.id, details),
      tasks.update(task.id, { status: 'In Progress' }),
    ]);
    expect(edited.updatedAt > task.updatedAt).toBe(true);
    expect(started.updatedAt > edited.updatedAt).toBe(true);
    const moved = await tasks.update(task.id, {
      projectId: release.id,
      status: 'Done',
    });
    expect(moved).toMatchObject({
      ...details,
      id: task.id,
      createdAt: task.createdAt,
      projectId: release.id,
      status: 'Done',
      revision: 4,
    });
    expect(moved.updatedAt > started.updatedAt).toBe(true);
    await projects.archive(release.id);
    db.close();
    await db.open();
    await expect(tasks.list()).resolves.toEqual([moved]);
    await projects.restore(release.id);
    await expect(tasks.list()).resolves.toEqual([moved]);
  });

  it('rejects blank titles and invalid relationships and keeps deletion durable', async () => {
    const { db, projects, tasks } = setup();
    const project = await projects.create('Website refresh');
    const missing = crypto.randomUUID();
    await expect(
      tasks.create({ projectId: project.id, title: '   ' }),
    ).rejects.toThrow();
    await expect(
      tasks.create({ projectId: missing, title: 'Fix header' }),
    ).rejects.toThrow('Project no longer exists');
    const task = await tasks.create({
      projectId: project.id,
      title: 'Fix header',
    });
    await expect(tasks.update(task.id, { projectId: missing })).rejects.toThrow(
      'Project no longer exists',
    );
    await expect(tasks.list()).resolves.toEqual([task]);
    await tasks.delete(task.id);
    db.close();
    await db.open();
    await expect(tasks.list()).resolves.toEqual([]);
    await expect(tasks.update(task.id, { status: 'Done' })).rejects.toThrow(
      'Task no longer exists',
    );
    const deleted = await db.tasks.get(task.id);
    expect(deleted?.deletedAt).toBe(deleted?.updatedAt);
    expect(deleted?.deletedAt).toBeTruthy();
  });
});

describe('task backups', () => {
  it('round-trips archived tasks, retains local moves, and protects deletions on repeat import', async () => {
    const source = setup();
    const target = setup();
    const website = await source.projects.create('Website refresh');
    const release = await source.projects.create('Release prep');
    const task = await source.tasks.create({
      projectId: website.id,
      title: 'Fix header',
      description: 'Menu wraps.\nCheck narrow screens.',
      type: 'Bug',
      priority: 'High',
      status: 'In Progress',
    });
    const abandoned = await source.tasks.create({
      projectId: website.id,
      title: 'Discarded draft',
    });
    await source.tasks.delete(abandoned.id);
    await source.projects.archive(website.id);

    const json = await exportBackup(source.db);
    expect(await restoreBackup(target.db, json)).toMatchObject({
      inserted: 4,
      conflicts: [],
    });
    expect(await restoreBackup(target.db, json)).toMatchObject({
      inserted: 0,
      skipped: 4,
      conflicts: [],
    });
    await expect(target.tasks.list()).resolves.toEqual([task]);
    await expect(target.projects.list()).resolves.toEqual(
      await source.projects.list(),
    );
    await expect(target.db.tasks.get(abandoned.id)).resolves.toEqual(
      await source.db.tasks.get(abandoned.id),
    );
    const moved = await target.tasks.update(task.id, {
      projectId: release.id,
      status: 'Done',
    });
    expect((await restoreBackup(target.db, json)).conflicts).toEqual([task.id]);
    await expect(target.tasks.list()).resolves.toEqual([moved]);
    await target.tasks.delete(task.id);
    expect((await restoreBackup(target.db, json)).conflicts).toEqual([task.id]);
    await expect(target.tasks.list()).resolves.toEqual([]);
  });

  it('rejects duplicate or malformed tasks and missing projects before writing any records', async () => {
    const source = setup();
    const target = setup();
    await new WorkoutRepository(source.db).create({
      title: 'Evening walk',
      minutes: 25,
    });
    const project = await source.projects.create('Website refresh');
    const task = await source.tasks.create({
      projectId: project.id,
      title: 'Fix header',
    });
    const backup = JSON.parse(await exportBackup(source.db));
    for (const [tasks, error] of [
      [[task, task], 'Duplicate record IDs'],
      [
        [{ ...task, projectId: crypto.randomUUID() }],
        'missing from this backup',
      ],
      [[{ ...task, status: 'Open' }], 'status'],
      [
        [{ ...task, updatedAt: '2000-01-01T00:00:00.000Z' }],
        'Invalid task chronology',
      ],
    ] as const) {
      await expect(
        restoreBackup(target.db, JSON.stringify({ ...backup, tasks })),
      ).rejects.toThrow(error);
    }
    await expect(target.db.workouts.count()).resolves.toBe(0);
    await expect(target.db.projects.count()).resolves.toBe(0);
    await expect(target.db.tasks.count()).resolves.toBe(0);
  });

  it('includes each parent in every part when a project spans the UTF-8 size limit', async () => {
    const source = setup();
    const target = setup();
    const project = await source.projects.create('Website refresh');
    const task = await source.tasks.create({
      projectId: project.id,
      title: 'Fix header',
      description: '界'.repeat(4000),
    });
    const more = Array.from({ length: 900 }, () => ({
      ...task,
      id: crypto.randomUUID(),
    }));
    await source.db.tasks.bulkAdd(more);
    const parts = await exportBackupChunks(source.db);
    expect(parts).toHaveLength(2);
    for (const json of parts.reverse()) {
      expect(new TextEncoder().encode(json).length).toBeLessThanOrEqual(
        MAX_BACKUP_BYTES,
      );
      const part = parseBackup(json);
      if (part.schemaVersion !== 4) throw new Error('Expected schema 4');
      expect(part.projects).toEqual([project]);
      expect(part.tasks.length).toBeGreaterThan(0);
      expect((await restoreBackup(target.db, json)).conflicts).toEqual([]);
    }
    await expect(target.db.tasks.toArray()).resolves.toEqual(
      await source.db.tasks.toArray(),
    );
  }, 30000);
});
