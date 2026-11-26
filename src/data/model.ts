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

export const MAX_PROJECT_NAME_LENGTH = 120;
export const projectNameSchema = z
  .string()
  .trim()
  .min(1, 'Enter a project name.')
  .max(MAX_PROJECT_NAME_LENGTH, 'Use 120 characters or fewer.');

export const projectSchema = z
  .object({
    id: z.uuid(),
    name: projectNameSchema,
    createdAt: timestampSchema,
    updatedAt: timestampSchema,
    archivedAt: timestampSchema.nullable(),
    revision: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
  })
  .strict()
  .refine(
    ({ createdAt, updatedAt, archivedAt }) =>
      createdAt <= updatedAt &&
      (archivedAt === null ||
        (createdAt <= archivedAt && archivedAt <= updatedAt)),
    'Invalid project chronology',
  );
export type Project = z.infer<typeof projectSchema>;

export const MAX_TASK_TITLE_LENGTH = 120;
export const MAX_TASK_DESCRIPTION_LENGTH = 4000;
export const taskTypes = ['Feature', 'Bug'] as const;
export const taskPriorities = ['Low', 'Medium', 'High'] as const;
export const taskStatuses = ['To Do', 'In Progress', 'Done'] as const;
export const taskDefaults = {
  description: '',
  type: 'Feature',
  priority: 'Medium',
  status: 'To Do',
} as const;

const taskFields = z.strictObject({
  projectId: z.uuid(),
  title: z.string().trim().min(1).max(MAX_TASK_TITLE_LENGTH),
  description: z.string().max(MAX_TASK_DESCRIPTION_LENGTH),
  type: z.enum(taskTypes),
  priority: z.enum(taskPriorities),
  status: z.enum(taskStatuses),
});
export const taskInputSchema = taskFields.extend({
  description: taskFields.shape.description.default(taskDefaults.description),
  type: taskFields.shape.type.default(taskDefaults.type),
  priority: taskFields.shape.priority.default(taskDefaults.priority),
  status: taskFields.shape.status.default(taskDefaults.status),
});
export type TaskInput = z.input<typeof taskInputSchema>;
export const taskChangesSchema = taskFields.partial();
export type TaskChanges = z.infer<typeof taskChangesSchema>;
export const taskSchema = taskFields
  .extend({
    id: z.uuid(),
    createdAt: timestampSchema,
    updatedAt: timestampSchema,
    deletedAt: timestampSchema.nullable(),
    revision: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
  })
  .refine(
    ({ createdAt, updatedAt, deletedAt }) =>
      createdAt <= updatedAt && (deletedAt === null || deletedAt === updatedAt),
    'Invalid task chronology',
  );
export type Task = z.infer<typeof taskSchema>;

export interface LocalRepository<T, Input> {
  list(): Promise<T[]>;
  get(id: string): Promise<T | undefined>;
  create(input: Input): Promise<T>;
  update(id: string, input: Input): Promise<T>;
  delete(id: string): Promise<void>;
}
