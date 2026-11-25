import { z } from 'zod';
export const timestampSchema = z.iso.datetime({ precision: 3 });
const workoutFields = z
  .object({
    id: z.uuid(),
    title: z.string().trim().min(1).max(120),
    minutes: z.number().int().min(1).max(1440),
    createdAt: timestampSchema,
    updatedAt: timestampSchema,
    deletedAt: timestampSchema.nullable(),
    revision: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
  })
  .strict();
export const workoutInputSchema = workoutFields.pick({
  title: true,
  minutes: true,
});
export const workoutSchema = workoutFields.superRefine((record, context) => {
  if (
    record.updatedAt < record.createdAt ||
    (record.deletedAt && record.deletedAt !== record.updatedAt)
  ) {
    context.addIssue({ code: 'custom', message: 'Invalid record chronology' });
  }
});
export type Workout = z.infer<typeof workoutSchema>;
export type WorkoutInput = z.infer<typeof workoutInputSchema>;

export interface LocalRepository<T, Input> {
  list(): Promise<T[]>;
  get(id: string): Promise<T | undefined>;
  create(input: Input): Promise<T>;
  update(id: string, input: Input): Promise<T>;
  delete(id: string): Promise<void>;
}
