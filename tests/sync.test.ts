import Dexie from 'dexie';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { exportBackup, parseBackup, restoreBackup } from '../src/data/backup';
import { AppDatabase } from '../src/data/database';
import {
  ProjectRepository,
  TaskRepository,
  WorkoutRepository,
} from '../src/data/repository';
import {
  createPssTransport,
  SyncEngine,
  SyncServiceError,
  type ExchangeRequest,
  type SyncTransport,
} from '../src/data/sync';
import type {
  ExchangePage,
  ServerSnapshot,
  SyncOperation,
} from '../src/data/sync-protocol';

const owner = '10000000-0000-4000-8000-000000000001';
const space = '10000000-0000-4000-8000-000000000002';
const now = '2026-01-01T00:00:00.000Z';
const databases: AppDatabase[] = [];

function device() {
  const db = new AppDatabase(`backlog-test-${crypto.randomUUID()}`);
  databases.push(db);
  const engine = new SyncEngine(db, async (_name, work) => work());
  return {
    db,
    engine,
    projects: new ProjectRepository(db),
    tasks: new TaskRepository(db),
    journal: new WorkoutRepository(db),
    connect: () => engine.connect({ principalId: owner, spaceId: space }),
  };
}

afterEach(async () => {
  for (const db of databases.splice(0)) {
    db.close();
    await Dexie.delete(db.name);
  }
});

// Small protocol fixture with the same ordering, version, cursor ceiling and
// deduplication behavior as PSS. Each test gets its own app/owner/space stream.
class PssFixture implements SyncTransport {
  readonly principalId = owner;
  readonly requests: ExchangeRequest[] = [];
  readonly history: ServerSnapshot[] = [];
  readonly current = new Map<string, ServerSnapshot>();
  readonly results = new Map<
    string,
    {
      op: SyncOperation;
      deviceId: string;
      result: ExchangePage['results'][number];
    }
  >();
  epoch = 1;

  constructor(private readonly pageSize = 25) {}

  async exchange(request: ExchangeRequest): Promise<ExchangePage> {
    expect(request.appId).toBe('backlog');
    expect(request.spaceId).toBe(space);
    expect(request.protocolVersion).toBe(1);
    expect(request.changes.length).toBeLessThanOrEqual(32);
    this.requests.push(structuredClone(request));
    const [epoch, after, ceiling] = request.cursor?.split(':').map(Number) ?? [
      this.epoch,
      0,
      0,
    ];
    if (epoch !== this.epoch)
      throw new SyncServiceError(409, 'CURSOR_RESET_REQUIRED');
    const results = request.changes.map((op) =>
      this.submit(op, request.deviceId),
    );
    const highWater = ceiling || this.history.length;
    const changes = this.history.slice(
      after,
      Math.min(highWater, after + this.pageSize),
    );
    const hasMore = after + changes.length < highWater;
    return structuredClone({
      protocolVersion: 1,
      results,
      acceptedOperationIds: results.flatMap((r) =>
        r.status === 'accepted' ? [r.operationId] : [],
      ),
      conflicts: results.filter((r) => r.status === 'conflict'),
      rejected: results.filter((r) => r.status === 'rejected'),
      changes,
      cursor: `${epoch}:${hasMore ? after + changes.length : highWater}:${hasMore ? highWater : 0}`,
      hasMore,
    });
  }

  private submit(
    op: SyncOperation,
    deviceId: string,
  ): ExchangePage['results'][number] {
    const prior = this.results.get(op.operationId);
    if (prior) {
      expect({ op, deviceId }).toEqual({
        op: prior.op,
        deviceId: prior.deviceId,
      });
      return prior.result;
    }
    const { operationId, recordId, kind } = op;
    const key = `${kind}:${recordId}`;
    const current = this.current.get(key) ?? null;
    const version = current?.serverVersion ?? null;
    let result: ExchangePage['results'][number];
    if (op.baseServerVersion !== version) {
      result = {
        operationId,
        status: 'conflict',
        code: 'VERSION_CONFLICT',
        current,
        serverVersion: version,
      };
    } else if (op.type === 'delete' && !current) {
      result = { operationId, status: 'rejected', code: 'RECORD_NOT_FOUND' };
    } else if (op.type === 'put' && current?.deleted && !op.resurrect) {
      result = {
        operationId,
        status: 'rejected',
        code: 'RESURRECTION_REQUIRES_CONSENT',
      };
    } else {
      const deleted = op.type === 'delete';
      const snapshot: ServerSnapshot = {
        kind,
        recordId,
        schemaVersion: 1,
        deleted,
        serverVersion: String(Number(version) + 1),
        value: deleted ? null : op.value,
        people: deleted ? current!.people : op.people,
        createdAt: now,
        updatedAt: now,
        updatedBy: owner,
        deviceId,
      };
      this.current.set(key, snapshot);
      this.history.push(snapshot);
      result = {
        operationId,
        status: 'accepted',
        serverVersion: snapshot.serverVersion,
      };
    }
    this.results.set(operationId, { op, deviceId, result });
    return result;
  }
}

async function catchUp(
  client: ReturnType<typeof device>,
  service: SyncTransport,
) {
  for (let pass = 0; pass < 4; pass++) {
    if (!(await client.engine.run(service)).needsAnotherPass) return;
  }
  throw new Error('Fixture did not catch up');
}

describe('Backlog sync persistence', () => {
  it('opens a v4 database in place, reconciles it, and exports a restorable pre-merge copy', async () => {
    const a = device(),
      b = device(),
      recovered = device(),
      service = new PssFixture(1);
    const shared = await b.projects.create('Website refresh');
    const remote = await b.projects.create('Remote release prep');
    const matching = await b.journal.create({
      title: 'Evening walk',
      minutes: 25,
    });
    const legacyProject = {
      ...shared,
      name: 'Local website refresh',
      archivedAt: shared.updatedAt,
    };
    const legacyTask = {
      id: crypto.randomUUID(),
      projectId: legacyProject.id,
      title: 'Fix header',
      description: 'Menu wraps.',
      priority: 'High',
      type: 'Bug',
      status: 'In Progress',
      createdAt: now,
      updatedAt: now,
      deletedAt: now,
      revision: 4,
    };
    const legacy = new Dexie(a.db.name);
    legacy.version(4).stores({
      workouts: '&id, updatedAt, deletedAt',
      projects: '&id',
      tasks: '&id',
    });
    await legacy.table('projects').add(legacyProject);
    await legacy.table('tasks').add(legacyTask);
    await legacy.table('workouts').add(matching);
    legacy.close();
    await a.db.open();
    expect(a.db.verno).toBe(5);
    expect(await a.db.projects.get(shared.id)).toEqual(legacyProject);
    expect(await a.db.tasks.get(legacyTask.id)).toEqual(legacyTask);
    expect(await a.db.syncRows.count()).toBe(0);

    await b.connect();
    await catchUp(b, service);
    await a.connect();
    const requestsBefore = service.requests.length;
    await catchUp(a, service);
    const requests = service.requests.slice(requestsBefore);
    expect(requests.slice(0, 3).every(({ changes }) => !changes.length)).toBe(
      true,
    );
    expect(requests.flatMap(({ changes }) => changes)).toEqual([]);
    expect(await a.db.projects.get(remote.id)).toEqual(remote);
    expect(await a.db.projects.get(shared.id)).toEqual(legacyProject);
    const status = await a.engine.status();
    expect(status.conflicts).toHaveLength(1);
    expect(status.conflicts[0]).toMatchObject({
      local: legacyProject,
      remote: { value: shared },
    });
    const [copy] = await a.engine.recoveryCopies();
    expect(copy.reason).toBe('Before initial reconciliation');
    expect(parseBackup(copy.backupParts[0])).toMatchObject({
      schemaVersion: 4,
      projects: [legacyProject],
      tasks: [legacyTask],
      records: [matching],
    });
    await restoreBackup(recovered.db, copy.backupParts[0]);
    expect(await recovered.db.tasks.get(legacyTask.id)).toEqual(legacyTask);
    const conflict = status.conflicts[0];
    await a.engine.resolveConflict(
      conflict.key,
      conflict.conflict!.token,
      'server',
    );
    const beforeUpload = service.requests.length;
    await catchUp(a, service);
    expect(
      service.requests
        .slice(beforeUpload)
        .flatMap(({ changes }) => changes)
        .map(({ type }) => type),
    ).toEqual(['put', 'delete']);
    expect(service.current.get(`task:${legacyTask.id}`)).toMatchObject({
      deleted: true,
      value: null,
    });
    await catchUp(b, service);
    expect(await b.db.tasks.get(legacyTask.id)).toEqual(legacyTask);
    expect(await b.tasks.list()).toEqual([]);
  });

  it('commits local writes and pending state atomically, including backup inserts', async () => {
    const a = device(),
      b = device();
    const project = await a.projects.create('Website refresh');
    const task = await a.tasks.create({
      projectId: project.id,
      title: 'Review header',
    });
    const addPending = vi
      .spyOn(a.db.syncRows, 'put')
      .mockRejectedValueOnce(new Error('IndexedDB interruption'));
    try {
      await expect(a.tasks.update(task.id, { status: 'Done' })).rejects.toThrow(
        'IndexedDB interruption',
      );
      expect(await a.db.tasks.get(task.id)).toEqual(task);
    } finally {
      addPending.mockRestore();
    }
    const json = await exportBackup(a.db);
    const restorePending = vi
      .spyOn(b.db.syncRows, 'put')
      .mockRejectedValueOnce(new Error('Interrupted restore'));
    await expect(restoreBackup(b.db, json)).rejects.toThrow(
      'Interrupted restore',
    );
    expect(await b.db.projects.count()).toBe(0);
    expect(await b.db.syncRows.count()).toBe(0);
    restorePending.mockRestore();
    await restoreBackup(b.db, json);
    expect((await b.engine.status()).dirty).toBe(2);
    await expect(
      b.engine.run({ principalId: owner, exchange: vi.fn() }),
    ).resolves.toEqual({ needsAnotherPass: false });
  });
});

describe('protocol v1 exchange', () => {
  it('replicates all domain fields, a move, both deletion forms, and archive/restore across devices', async () => {
    const a = device(),
      b = device(),
      service = new PssFixture(2);
    const website = await a.projects.create('Website refresh');
    const release = await a.projects.create('Release prep');
    const feature = await a.tasks.create({
      projectId: website.id,
      title: 'Review header',
    });
    const bug = await a.tasks.create({
      projectId: website.id,
      title: 'Fix header',
      description: 'Menu wraps.\nCheck narrow screens.',
      priority: 'High',
      type: 'Bug',
      status: 'In Progress',
    });
    const walk = await a.journal.create({ title: 'Evening walk', minutes: 25 });
    await a.connect();
    await catchUp(a, service);
    await b.connect();
    await catchUp(b, service);
    expect(await b.db.tasks.get(feature.id)).toEqual(feature);
    expect(await b.db.tasks.get(bug.id)).toEqual(bug);
    expect(await b.db.workouts.get(walk.id)).toEqual(walk);

    const moved = await b.tasks.update(bug.id, {
      projectId: release.id,
      title: 'Fix mobile header',
      priority: 'Low',
      status: 'Done',
    });
    const archived = await b.projects.archive(release.id);
    await b.tasks.delete(bug.id);
    await b.journal.delete(walk.id);
    await catchUp(b, service);
    await catchUp(a, service);
    expect(await a.db.projects.get(release.id)).toEqual(archived);
    expect(await a.db.tasks.get(bug.id)).toMatchObject({
      ...moved,
      updatedAt: expect.any(String),
      deletedAt: expect.any(String),
      revision: 3,
    });
    expect(await a.db.tasks.get(bug.id)).toEqual(await b.db.tasks.get(bug.id));
    expect(await a.db.workouts.get(walk.id)).toEqual(
      await b.db.workouts.get(walk.id),
    );
    expect(await a.tasks.list()).toEqual([feature]);
    expect(service.current.get(`task:${bug.id}`)).toMatchObject({
      deleted: true,
      value: null,
    });

    const restored = await a.projects.restore(release.id);
    await catchUp(a, service);
    await catchUp(b, service);
    expect(await b.db.projects.get(release.id)).toEqual(restored);
    expect(await b.db.tasks.get(bug.id)).toMatchObject({
      projectId: release.id,
      deletedAt: expect.any(String),
    });
  });

  it('resends the identical operation after a lost reply and preserves a later local edit through reopen', async () => {
    const a = device(),
      service = new PssFixture();
    await a.connect();
    await catchUp(a, service);
    const item = await a.projects.create('Website refresh');
    const flaky: SyncTransport = {
      principalId: owner,
      async exchange(request) {
        await service.exchange(request);
        throw new Error('Response lost after commit');
      },
    };
    await expect(a.engine.run(flaky)).rejects.toThrow('Response lost');
    const first = service.requests.at(-1)!;
    const later = await a.projects.rename(item.id, 'Website relaunch');
    a.db.close();
    await a.db.open();
    await catchUp(a, service);
    const attempted = service.requests.filter(
      (request) => request.changes.length,
    );
    expect(attempted[1]).toEqual(first);
    expect(attempted[2].changes[0]).toMatchObject({
      baseServerVersion: '1',
      value: later,
    });
    expect(attempted[2].changes[0].operationId).not.toBe(
      first.changes[0].operationId,
    );
    expect(service.history.map(({ value }) => value)).toEqual([item, later]);
    expect((await a.engine.status()).dirty).toBe(0);
  });

  it('holds divergent edits, requires a fresh comparison, and uses a new ID for an explicit choice', async () => {
    const a = device(),
      b = device(),
      service = new PssFixture(1);
    const project = await a.projects.create('Website refresh');
    const task = await a.tasks.create({
      projectId: project.id,
      title: 'Fix header',
    });
    await a.connect();
    await catchUp(a, service);
    await b.connect();
    await catchUp(b, service);
    await a.tasks.update(task.id, { description: 'Local copy' });
    const shared = await b.tasks.update(task.id, {
      description: 'Shared copy',
    });
    await catchUp(b, service);
    await catchUp(a, service);
    const [conflict] = (await a.engine.status()).conflicts;
    expect(conflict.remote?.value).toEqual(shared);
    expect(conflict.local).toMatchObject({ description: 'Local copy' });
    const local = await a.tasks.update(task.id, { priority: 'High' });
    await expect(
      a.engine.resolveConflict(conflict.key, conflict.conflict!.token, 'local'),
    ).rejects.toThrow('comparison changed');
    const [fresh] = (await a.engine.status()).conflicts;
    await a.engine.resolveConflict(fresh.key, fresh.conflict!.token, 'local');
    await catchUp(a, service);
    await catchUp(b, service);
    expect(await b.db.tasks.get(task.id)).toEqual(local);
    const resolution = service.requests
      .flatMap(({ changes }) => changes)
      .at(-1)!;
    expect(resolution.operationId).not.toBe(
      conflict.attempt!.operation.operationId,
    );
    expect(resolution.baseServerVersion).toBe('2');
  });

  it('requires an explicit local choice before resurrecting a deleted shared task', async () => {
    const a = device(),
      b = device(),
      c = device(),
      service = new PssFixture();
    const project = await a.projects.create('Website refresh');
    const task = await a.tasks.create({
      projectId: project.id,
      title: 'Fix header',
    });
    const old = await exportBackup(a.db);
    await a.connect();
    await catchUp(a, service);
    await a.tasks.delete(task.id);
    await catchUp(a, service);
    await restoreBackup(b.db, old);
    await b.connect();
    await catchUp(b, service);
    const [conflict] = (await b.engine.status()).conflicts;
    expect(conflict.remote?.deleted).toBe(true);
    expect((await b.tasks.list())[0]).toEqual(task);
    const written = service.history.length;
    await b.engine.resolveConflict(
      conflict.key,
      conflict.conflict!.token,
      'server',
    );
    await catchUp(b, service);
    expect(await b.tasks.list()).toEqual([]);
    expect(await b.db.tasks.get(task.id)).toEqual(
      await a.db.tasks.get(task.id),
    );
    expect(service.history).toHaveLength(written);
    const copy = (await b.engine.recoveryCopies()).find(({ reason }) =>
      reason.startsWith('Before conflict resolution'),
    )!;
    expect(parseBackup(copy.backupParts[0])).toMatchObject({ tasks: [task] });

    await restoreBackup(c.db, old);
    await c.connect();
    await catchUp(c, service);
    expect(service.history).toHaveLength(written);
    const [choice] = (await c.engine.status()).conflicts;
    await c.engine.resolveConflict(choice.key, choice.conflict!.token, 'local');
    await catchUp(c, service);
    const resurrection = service.requests
      .flatMap(({ changes }) => changes)
      .at(-1);
    expect(resurrection).toMatchObject({
      type: 'put',
      resurrect: true,
      baseServerVersion: choice.remote?.serverVersion,
    });
    await catchUp(b, service);
    expect(await b.tasks.list()).toEqual([task]);
  });

  it('stages cursor recovery read-only and keeps uncertain operations for explicit review', async () => {
    const a = device(),
      service = new PssFixture(1);
    const item = await a.projects.create('Website refresh');
    await a.connect();
    await catchUp(a, service);
    const local = await a.projects.rename(item.id, 'Local relaunch');
    await expect(
      a.engine.run({
        principalId: owner,
        async exchange() {
          throw new Error('Offline');
        },
      }),
    ).rejects.toThrow('Offline');
    const pending = (await a.db.syncRows.get(`project:${item.id}`))!.attempt;
    service.epoch++;
    const start = service.requests.length;
    await catchUp(a, service);
    expect(
      service.requests.slice(start + 1).every(({ changes }) => !changes.length),
    ).toBe(true);
    const [conflict] = (await a.engine.status()).conflicts;
    expect(conflict).toMatchObject({
      attempt: pending,
      local,
      remote: { value: item },
    });
    expect(
      (await a.engine.recoveryCopies()).map(({ reason }) => reason).sort(),
    ).toEqual([
      'Before cursor recovery',
      'Before initial reconciliation',
      'Before recovery reconciliation',
    ]);
    await a.engine.resolveConflict(
      conflict.key,
      conflict.conflict!.token,
      'server',
    );
    expect(await a.db.projects.get(item.id)).toEqual(item);
  });

  it('resumes an interrupted first snapshot, catches late writes, and waits for a missing project', async () => {
    const a = device(),
      b = device(),
      service = new PssFixture(1);
    const parentId = crypto.randomUUID(),
      childId = crypto.randomUUID(),
      deviceId = crypto.randomUUID();
    const base = { createdAt: now, updatedAt: now, revision: 1 };
    const request: ExchangeRequest = {
      protocolVersion: 1,
      appId: 'backlog',
      deviceId,
      spaceId: space,
      cursor: null,
      limit: 25,
      changes: [],
    };
    const put = (
      kind: 'task' | 'project',
      value: Extract<SyncOperation, { type: 'put' }>['value'],
    ): SyncOperation => ({
      operationId: crypto.randomUUID(),
      recordId: value.id,
      kind,
      type: 'put',
      schemaVersion: 1,
      baseServerVersion: null,
      value,
      people: [],
      resurrect: false,
    });
    const child = {
      ...base,
      id: childId,
      projectId: parentId,
      title: 'Review header',
      description: '',
      type: 'Feature',
      priority: 'Medium',
      status: 'To Do',
      deletedAt: null,
    } as const;
    const other = {
      ...base,
      id: crypto.randomUUID(),
      name: 'Release prep',
      archivedAt: null,
    };
    await service.exchange({
      ...request,
      changes: [put('task', child), put('project', other)],
    });
    const local = await a.projects.create('Local draft');
    await a.connect();
    await expect(
      a.engine.run({
        principalId: owner,
        async exchange(input) {
          if (input.cursor) throw new Error('Offline during initial download');
          return service.exchange(input);
        },
      }),
    ).rejects.toThrow('Offline during initial download');
    const partial = (await a.engine.status()).state;
    expect(partial).toMatchObject({ phase: 'initial', hasMore: true });
    expect(await a.db.projects.toArray()).toEqual([local]);
    expect(await a.db.tasks.count()).toBe(0);
    expect(await a.engine.recoveryCopies()).toEqual([]);
    const late = {
      ...base,
      id: crypto.randomUUID(),
      name: 'Late shared project',
      archivedAt: null,
    };
    await service.exchange({ ...request, changes: [put('project', late)] });
    a.db.close();
    await a.db.open();
    const start = service.requests.length;
    await catchUp(a, service);
    expect(service.requests[start]).toMatchObject({
      cursor: partial!.cursor,
      changes: [],
    });
    expect((await a.engine.status()).deferred).toBe(1);
    expect(await a.db.projects.get(late.id)).toEqual(late);
    expect(
      (await a.engine.recoveryCopies())[0].remote.map(
        ({ recordId }) => recordId,
      ),
    ).not.toContain(late.id);
    expect(await a.db.tasks.count()).toBe(0);
    const parent = {
      ...base,
      id: parentId,
      name: 'Website refresh',
      archivedAt: null,
    };
    await service.exchange({ ...request, changes: [put('project', parent)] });
    await catchUp(a, service);
    expect((await a.engine.status()).deferred).toBe(0);
    expect(await a.db.tasks.get(childId)).toEqual(child);
    expect(await a.engine.recoveryCopies()).toHaveLength(1);
    await b.connect();
    await catchUp(b, service);
    expect(await b.db.projects.get(parentId)).toEqual(parent);
    expect(await b.db.tasks.get(childId)).toEqual(child);
  });

  it('commits neither acknowledgements nor cursors from a malformed response', async () => {
    const a = device(),
      service = new PssFixture();
    await a.connect();
    await catchUp(a, service);
    const item = await a.projects.create('Website refresh');
    const before = (await a.engine.status()).state;
    const invalid: SyncTransport = {
      principalId: owner,
      async exchange(request) {
        const page = await service.exchange(request);
        return {
          ...page,
          changes: [{ ...page.changes[0], value: { id: item.id } }],
        };
      },
    };
    await expect(a.engine.run(invalid)).rejects.toThrow(
      'Invalid Backlog sync response',
    );
    expect((await a.engine.status()).state).toEqual(before);
    expect(await a.db.projects.get(item.id)).toEqual(item);
    expect((await a.engine.status()).dirty).toBe(1);
    await catchUp(a, service);
    expect(service.history).toHaveLength(1);
    expect((await a.engine.status()).dirty).toBe(0);
  });

  it('uses same-origin session credentials and rejects a mismatched owner or space', async () => {
    const a = device();
    await a.connect();
    await expect(
      a.engine.connect({ principalId: owner, spaceId: crypto.randomUUID() }),
    ).rejects.toThrow('different PSS owner or space');
    const request = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ error: { code: 'APP_NOT_FOUND' } }), {
        status: 404,
      }),
    );
    await expect(
      a.engine.run(
        createPssTransport(
          { principalId: crypto.randomUUID(), csrfToken: 'fixture' },
          request,
        ),
      ),
    ).rejects.toThrow('different owner');
    expect(request).not.toHaveBeenCalled();
    await expect(
      a.engine.run(
        createPssTransport(
          { principalId: owner, csrfToken: 'fixture' },
          request,
        ),
      ),
    ).rejects.toMatchObject({ code: 'APP_NOT_FOUND' });
    expect(request).toHaveBeenCalledWith(
      '/api/v1/apps/backlog/exchange',
      expect.objectContaining({
        method: 'POST',
        credentials: 'same-origin',
        redirect: 'error',
        cache: 'no-store',
        headers: {
          'Content-Type': 'application/json',
          'X-CSRF-Token': 'fixture',
        },
      }),
    );
    expect((await a.engine.status()).state?.phase).toBe('initial');
    await expect(
      a.projects.create('Saved while service is unavailable'),
    ).resolves.toMatchObject({ revision: 1 });
  });
});
