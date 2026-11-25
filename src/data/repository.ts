import type { AppDatabase } from './database';
import {
  workoutInputSchema,
  workoutSchema,
  type LocalRepository,
  type Workout,
  type WorkoutInput,
} from './model';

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
    await this.db.workouts.add(record);
    return record;
  }
  async update(id: string, input: WorkoutInput) {
    return this.mutate(id, workoutInputSchema.parse(input));
  }
  async delete(id: string) {
    await this.mutate(id, null);
  }
  private async mutate(id: string, input: WorkoutInput | null) {
    return this.db.transaction('rw', this.db.workouts, async () => {
      const previous = await this.db.workouts.get(id);
      if (!previous || previous.deletedAt)
        throw new Error('Record no longer exists');
      // Monotonic even with a backwards clock or two edits within a millisecond.
      const now = new Date(
        Math.max(Date.now(), Date.parse(previous.updatedAt) + 1),
      ).toISOString();
      const next = workoutSchema.parse({
        ...previous,
        ...input,
        updatedAt: now,
        deletedAt: input === null ? now : null,
        revision: previous.revision + 1,
      });
      await this.db.workouts.put(next);
      return next;
    });
  }
}
