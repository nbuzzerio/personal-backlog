import { z } from 'zod';

const sessionSchema = z.object({
  principalId: z.uuid(),
  csrfToken: z.string().min(1),
  expiresAt: z.number().int(),
});
const spaceSchema = z.object({
  id: z.uuid(),
  name: z.string().min(1),
  kind: z.enum(['personal', 'shared']),
  archived: z.boolean(),
});
const directoryPageSchema = z.object({
  items: z.array(spaceSchema).max(100),
  hasMore: z.boolean(),
  after: z.uuid().nullable(),
});
const errorSchema = z.object({
  error: z.object({ code: z.string().regex(/^[A-Z0-9_]{1,80}$/) }),
});

export type PssSession = z.infer<typeof sessionSchema>;
export type PssSpace = z.infer<typeof spaceSchema>;

export class SyncServiceError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    readonly retryAfter = 0,
  ) {
    super(`Backlog sync service returned ${code}.`);
  }
}

export async function requestPss(
  path: string,
  signal?: AbortSignal,
  post?: { body: unknown; csrfToken?: string },
  fetchRequest: typeof fetch = (...args) => fetch(...args),
): Promise<unknown> {
  const timeout = AbortSignal.timeout(20_000);
  // Production Backlog and the household cookie share the canonical origin.
  const response = await fetchRequest(`/api/v1/${path}`, {
    method: post ? 'POST' : 'GET',
    credentials: 'same-origin',
    cache: 'no-store',
    redirect: 'error',
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    ...(post && {
      headers: {
        'Content-Type': 'application/json',
        ...(post.csrfToken && { 'X-CSRF-Token': post.csrfToken }),
      },
      body: JSON.stringify(post.body),
    }),
  });
  if (!response.ok) {
    const body: unknown = await response.json().catch(() => null);
    const parsed = errorSchema.safeParse(body);
    const retry = response.headers.get('Retry-After');
    const delay = retry
      ? /^\d+$/.test(retry)
        ? Number(retry) * 1000
        : Date.parse(retry) - Date.now()
      : 0;
    throw new SyncServiceError(
      response.status,
      parsed.success ? parsed.data.error.code : `HTTP_${response.status}`,
      Number.isFinite(delay) ? Math.max(0, delay) : 0,
    );
  }
  return response.status === 204 ? undefined : response.json();
}

export async function restoreSession(signal: AbortSignal) {
  return sessionSchema.parse(await requestPss('auth/session', signal));
}

export async function signIn(password: string, signal: AbortSignal) {
  return sessionSchema.parse(
    await requestPss('auth/household-login', signal, { body: { password } }),
  );
}

export async function signOut(session: PssSession, signal: AbortSignal) {
  await requestPss('auth/logout', signal, {
    body: {},
    csrfToken: session.csrfToken,
  });
}

export async function listSpaces(signal: AbortSignal) {
  const spaces: PssSpace[] = [];
  let after: string | null = null;
  do {
    const path =
      'spaces?limit=100' + (after ? `&after=${encodeURIComponent(after)}` : '');
    const page = directoryPageSchema.parse(await requestPss(path, signal));
    spaces.push(...page.items.filter((space) => !space.archived));
    if (page.hasMore && (!page.after || (after && page.after <= after))) {
      throw new Error('The sync space directory did not advance.');
    }
    after = page.hasMore ? page.after : null;
  } while (after);
  return spaces;
}

export async function getSpace(id: string, signal: AbortSignal) {
  const space = spaceSchema.parse(
    await requestPss(`spaces/${encodeURIComponent(id)}`, signal),
  );
  if (space.id !== id) throw new Error('Unexpected sync space response.');
  return space;
}
