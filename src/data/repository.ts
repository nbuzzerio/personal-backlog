import type { AppDatabase } from './database';
import { markPending } from './sync-state';
import {
  projectNameSchema,
  projectSchema,
  taskChangesSchema,
  taskInputSchema,
  taskSchema,
  workoutInputSchema,
  workoutSchema,
  type LocalRepository,
  type Project,
  type TaskChanges,
  type TaskInput,
  type Workout,
  type WorkoutInput,
} from './model';

// Monotonic even with a backwards clock or two edits within a millisecond.
function nextTimestamp(previous: string) {
  return new Date(Math.max(Date.now(), Date.parse(previous) + 1)).toISOString();
}

export class WorkoutRepository
  implements LocalRepository<Workout, WorkoutInput>
{
  constructor(readonly db: AppDatabase) {}
  async list() {
    return (await this.db.workouts.toArray())
      .filter((record) => !record.deletedAt)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }
  get(id: string) {
    return this.db.workouts.get(id);
  }
  async create(input: WorkoutInput) {
    const now = new Date().toISOString();
    const record = workoutSchema.parse({
      ...workoutInputSchema.parse(input),
      id: crypto.randomUUID(),
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
      revision: 1,
    });
    await this.db.transaction(
      'rw',
      [this.db.workouts, this.db.syncRows],
      async () => {
        await this.db.workouts.add(record);
        await markPending(this.db, 'workout', record.id);
      },
    );
    return record;
  }
  async update(id: string, input: WorkoutInput) {
    return this.mutate(id, workoutInputSchema.parse(input));
  }
  async delete(id: string) {
    await this.mutate(id, null);
  }
  private async mutate(id: string, input: WorkoutInput | null) {
    return this.db.transaction(
      'rw',
      [this.db.workouts, this.db.syncRows],
      async () => {
        const previous = await this.db.workouts.get(id);
        if (!previous || previous.deletedAt)
          throw new Error('Record no longer exists');
        const now = nextTimestamp(previous.updatedAt);
        const next = workoutSchema.parse({
          ...previous,
          ...input,
          updatedAt: now,
          deletedAt: input === null ? now : null,
          revision: previous.revision + 1,
        });
        await this.db.workouts.put(next);
        await markPending(this.db, 'workout', next.id);
        return next;
      },
    );
  }
}

export class ProjectRepository {
  constructor(readonly db: AppDatabase) {}

  async list() {
    return (await this.db.projects.toArray()).sort(
      (a, b) =>
        b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id),
    );
  }

  async create(name: string) {
    const now = new Date().toISOString();
    const project = projectSchema.parse({
      id: crypto.randomUUID(),
      name,
      createdAt: now,
      updatedAt: now,
      archivedAt: null,
      revision: 1,
    });
    await this.db.transaction(
      'rw',
      [this.db.projects, this.db.syncRows],
      async () => {
        await this.db.projects.add(project);
        await markPending(this.db, 'project', project.id);
      },
    );
    return project;
  }

  async rename(id: string, name: string) {
    return this.mutate(id, { name: projectNameSchema.parse(name) });
  }

  archive(id: string) {
    return this.mutate(id, { archived: true });
  }

  restore(id: string) {
    return this.mutate(id, { archived: false });
  }

  private mutate(id: string, changes: { name?: string; archived?: boolean }) {
    return this.db.transaction(
      'rw',
      [this.db.projects, this.db.syncRows],
      async () => {
        const previous = await this.db.projects.get(id);
        if (!previous) throw new Error('Project no longer exists.');

        const updatedAt = nextTimestamp(previous.updatedAt);
        const name = changes.name ?? previous.name;
        let archivedAt = previous.archivedAt;
        if (changes.archived === true) archivedAt ??= updatedAt;
        if (changes.archived === false) archivedAt = null;
        if (name === previous.name && archivedAt === previous.archivedAt)
          return previous;

        const project: Project = projectSchema.parse({
          ...previous,
          name,
          archivedAt,
          updatedAt,
          revision: previous.revision + 1,
        });
        await this.db.projects.put(project);
        await markPending(this.db, 'project', project.id);
        return project;
      },
    );
  }
}

export class TaskRepository {
  constructor(readonly db: AppDatabase) {}

  async list() {
    return (await this.db.tasks.toArray())
      .filter((task) => task.deletedAt === null)
      .sort(
        (a, b) =>
          a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id),
      );
  }

  async create(input: TaskInput) {
    const now = new Date().toISOString();
    const task = taskSchema.parse({
      ...taskInputSchema.parse(input),
      id: crypto.randomUUID(),
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
      revision: 1,
    });
    return this.db.transaction(
      'rw',
      [this.db.projects, this.db.tasks, this.db.syncRows],
      async () => {
        await this.requireProject(task.projectId);
        await this.db.tasks.add(task);
        await markPending(this.db, 'task', task.id);
        return task;
      },
    );
  }

  async update(id: string, changes: TaskChanges) {
    return this.mutate(id, taskChangesSchema.parse(changes));
  }

  async delete(id: string) {
    await this.mutate(id, null);
  }

  private async requireProject(id: string) {
    if (!(await this.db.projects.get(id))) {
      throw new Error('Project no longer exists.');
    }
  }

  private mutate(id: string, changes: TaskChanges | null) {
    return this.db.transaction(
      'rw',
      [this.db.projects, this.db.tasks, this.db.syncRows],
      async () => {
        const previous = await this.db.tasks.get(id);
        if (!previous || previous.deletedAt)
          throw new Error('Task no longer exists.');

        const updatedAt = nextTimestamp(previous.updatedAt);
        const task = taskSchema.parse({
          ...previous,
          ...changes,
          updatedAt,
          deletedAt: changes === null ? updatedAt : null,
          revision: previous.revision + 1,
        });
        if (task.projectId !== previous.projectId)
          await this.requireProject(task.projectId);
        await this.db.tasks.put(task);
        await markPending(this.db, 'task', task.id);
        return task;
      },
    );
  }
}
