import { z } from 'zod';
import { appConfig } from '../../config/app';
import { requestPss } from './pss-api';
import {
  projectSchema,
  taskSchema,
  timestampSchema,
  workoutSchema,
} from './model';

const schemas = {
  project: projectSchema,
  task: taskSchema,
  workout: workoutSchema,
};
const kindSchema = z.enum(['project', 'task', 'workout']);
const versionSchema = z.string().regex(/^[1-9][0-9]{0,14}$/);
const cursorSchema = z.string().min(1).max(2048);
const peopleSchema = z
  .array(
    z.strictObject({
      personId: z.uuid(),
      role: z
        .string()
        .max(48)
        .regex(/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/),
    }),
  )
  .max(64);

export type RecordKind = z.infer<typeof kindSchema>;
export type DomainRecord = z.infer<(typeof schemas)[RecordKind]>;

export function sameRecord(a: object | null, b: object | null) {
  return (
    a === b ||
    (!!a &&
      !!b &&
      Object.keys(a).length === Object.keys(b).length &&
      Object.entries(a).every(
        ([key, value]) =>
          Object.hasOwn(b, key) && Reflect.get(b, key) === value,
      ))
  );
}

const snapshotSchema = z
  .strictObject({
    kind: kindSchema,
    recordId: z.uuid(),
    schemaVersion: z.literal(1),
    value: z.record(z.string(), z.json()).nullable(),
    people: peopleSchema,
    deleted: z.boolean(),
    serverVersion: versionSchema,
    createdAt: timestampSchema,
    updatedAt: timestampSchema,
    updatedBy: z.uuid(),
    deviceId: z.uuid(),
  })
  .transform((snapshot, context) => {
    if (snapshot.deleted && snapshot.value === null) {
      return { ...snapshot, value: null };
    }
    const parsed = schemas[snapshot.kind].safeParse(snapshot.value);
    if (
      snapshot.deleted ||
      !parsed.success ||
      parsed.data.id !== snapshot.recordId ||
      !sameRecord(snapshot.value, parsed.data)
    ) {
      context.addIssue({ code: 'custom', message: 'Invalid Backlog record' });
      return z.NEVER;
    }
    return { ...snapshot, value: parsed.data };
  });
export type ServerSnapshot = z.infer<typeof snapshotSchema>;

const acceptedSchema = z.strictObject({
  operationId: z.uuid(),
  status: z.literal('accepted'),
  serverVersion: versionSchema,
});
const rejectedSchema = z.strictObject({
  operationId: z.uuid().nullable(),
  status: z.literal('rejected'),
  code: z.string().max(80),
});
const conflictSchema = z.strictObject({
  operationId: z.uuid(),
  status: z.literal('conflict'),
  code: z.literal('VERSION_CONFLICT'),
  current: snapshotSchema.nullable(),
  serverVersion: versionSchema.nullable(),
});
const responseSchema = z.strictObject({
  protocolVersion: z.literal(1),
  acceptedOperationIds: z.array(z.uuid()).max(32),
  results: z
    .array(
      z.discriminatedUnion('status', [
        acceptedSchema,
        rejectedSchema,
        conflictSchema,
      ]),
    )
    .max(32),
  rejected: z.array(rejectedSchema).max(32),
  conflicts: z.array(conflictSchema).max(32),
  changes: z.array(snapshotSchema).max(50),
  cursor: cursorSchema,
  hasMore: z.boolean(),
});
export type ExchangePage = z.infer<typeof responseSchema>;

type OperationIdentity = {
  operationId: string;
  baseServerVersion: string | null;
  kind: RecordKind;
  recordId: string;
};
export type SyncOperation = OperationIdentity &
  (
    | { type: 'delete' }
    | {
        type: 'put';
        schemaVersion: 1;
        value: DomainRecord;
        people: ServerSnapshot['people'];
        resurrect: boolean;
      }
  );
export type ExchangeRequest = {
  protocolVersion: 1;
  appId: typeof appConfig.id;
  deviceId: string;
  spaceId: string;
  cursor: string | null;
  limit: number;
  changes: SyncOperation[];
};

export function parseExchangePage(
  raw: unknown,
  request: ExchangeRequest,
): ExchangePage {
  const parsed = responseSchema.safeParse(raw);
  if (!parsed.success)
    throw new Error(
      'Invalid Backlog sync response. Saved changes are available for retry.',
    );
  const page = parsed.data;
  const matchingResults =
    page.results.length === request.changes.length &&
    page.results.every((result, index) => {
      const operation = request.changes[index];
      if (result.operationId !== operation.operationId) return false;
      if (result.status === 'accepted')
        return (
          Number(result.serverVersion) ===
          Number(operation.baseServerVersion) + 1
        );
      if (result.status !== 'conflict') return true;
      return (
        result.serverVersion === (result.current?.serverVersion ?? null) &&
        (!result.current ||
          (result.current.kind === operation.kind &&
            result.current.recordId === operation.recordId))
      );
    });
  if (
    !matchingResults ||
    page.changes.length > request.limit ||
    (page.hasMore &&
      (!page.changes.length || page.cursor === request.cursor)) ||
    JSON.stringify(page.acceptedOperationIds) !==
      JSON.stringify(
        page.results.flatMap((result) =>
          result.status === 'accepted' ? [result.operationId] : [],
        ),
      ) ||
    JSON.stringify(page.rejected) !==
      JSON.stringify(
        page.results.filter((result) => result.status === 'rejected'),
      ) ||
    JSON.stringify(page.conflicts) !==
      JSON.stringify(
        page.results.filter((result) => result.status === 'conflict'),
      )
  ) {
    throw new Error(
      'Inconsistent Backlog sync response. Saved changes are available for retry.',
    );
  }
  return page;
}

export interface SyncTransport {
  readonly principalId: string;
  exchange(request: ExchangeRequest, signal?: AbortSignal): Promise<unknown>;
}

// The caller supplies the current PSS session; no credentials enter IndexedDB.
export function createPssTransport(
  session: { principalId: string; csrfToken: string },
  fetchRequest: typeof fetch = (...args) => fetch(...args),
): SyncTransport {
  const { principalId, csrfToken } = session;
  return {
    principalId,
    exchange(request, signal) {
      return requestPss(
        `apps/${appConfig.id}/exchange`,
        signal,
        { body: request, csrfToken },
        fetchRequest,
      );
    },
  };
}
