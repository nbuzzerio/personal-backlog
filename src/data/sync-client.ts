import { liveQuery } from 'dexie';
import { appConfig } from '../../config/app';
import type { AppDatabase } from './database';
import {
  getSpace,
  listSpaces,
  restoreSession,
  signIn,
  signOut,
  SyncServiceError,
  type PssSession,
  type PssSpace,
} from './pss-api';
import { createPssTransport, SyncEngine } from './sync';
import type { SyncState } from './sync-state';

type Activity = 'sync' | 'sign-in' | 'sign-out' | 'connect';

export type SyncView = {
  online: boolean;
  auth: 'unknown' | 'signed-out' | 'signed-in';
  activity: Activity | null;
  binding?: SyncState;
  pending: number | null;
  conflicts: number;
  deferred: number;
  spaceName: string;
  spaces: PssSpace[];
  error: string;
};

export function initialSyncView(): SyncView {
  return {
    online: navigator.onLine,
    auth: 'unknown',
    activity: null,
    pending: null,
    conflicts: 0,
    deferred: 0,
    spaceName: '',
    spaces: [],
    error: '',
  };
}

class SyncSetupError extends Error {}

const rateLimited = 'Too many requests. Wait a moment, then try again.';

function message(error: unknown, activity: Activity) {
  if (error instanceof SyncSetupError) return error.message;
  if (error instanceof SyncServiceError) {
    if (error.status === 429) return rateLimited;
    if (error.code === 'APP_NOT_FOUND')
      return 'Backlog is not enabled on the sync service. Ask the household owner to enable it, then select Sync.';
    if (error.code === 'ORIGIN_REJECTED')
      return 'Open Backlog at www.nickbuzzerio.com to use household sync.';
    if (error.code === 'NOT_FOUND')
      return 'The connected space is unavailable. Ask the household owner to check the space, then select Sync.';
    if (error.code === 'DEVICE_UNAVAILABLE')
      return 'This device cannot sync. Ask the household owner to check its access.';
  }
  if (activity === 'sign-in')
    return 'Could not sign in. Check your connection and try again.';
  if (activity === 'sign-out')
    return 'Could not sign out. Check your connection and try again.';
  return 'Sync could not finish. Local changes are safe. Check your connection and try again.';
}

function isRetryable(error: unknown) {
  if (error instanceof SyncServiceError)
    return error.status >= 500 || error.status === 429;
  return (
    error instanceof TypeError ||
    error instanceof SyntaxError ||
    (error instanceof DOMException && error.name === 'TimeoutError')
  );
}

function readStatus(db: AppDatabase) {
  return db.transaction(
    'r',
    [db.syncState, db.syncRows, db.projects, db.tasks, db.workouts],
    async () => {
      const [binding, dirty, conflicts, deferred] = await Promise.all([
        db.syncState.get(appConfig.id),
        db.syncRows.where('dirty').equals(1).toArray(),
        db.syncRows.orderBy('conflict.token').count(),
        db.syncRows.orderBy('deferredParent').count(),
      ]);
      // Before reconciliation, older databases can hold records without rows.
      const pending =
        binding && binding.phase !== 'initial'
          ? dirty.length
          : (await db.projects.count()) +
            (await db.tasks.count()) +
            (await db.workouts.count());
      return {
        status: { binding, pending, conflicts, deferred },
        changes: new Set(dirty.flatMap((row) => row.localChangeId ?? [])),
      };
    },
  );
}

export function startBacklogSync(
  db: AppDatabase,
  publish: (view: SyncView) => void,
) {
  const lifetime = new AbortController();
  const { signal } = lifetime;
  const engine = new SyncEngine(db);
  const channel =
    typeof BroadcastChannel === 'undefined'
      ? null
      : new BroadcastChannel('household-session');
  let view = initialSyncView();
  let session: PssSession | null = null;
  let timer: ReturnType<typeof setTimeout>;
  let queued = false;
  let refreshQueued = false;
  let retryAt = 0;
  let rateLimitUntil = 0;
  let failures = 0;

  function update(patch: Partial<SyncView>) {
    if (signal.aborted) return;
    view = { ...view, ...patch };
    publish(view);
  }

  function setSession(next: PssSession | null) {
    signal.throwIfAborted();
    const changedOwner = session?.principalId !== next?.principalId;
    session = next;
    update({
      auth: next ? 'signed-in' : 'signed-out',
      ...((changedOwner || !next) && { spaces: [], spaceName: '' }),
    });
  }

  async function withSession<T>(
    work: (current: PssSession) => Promise<T>,
    refresh = false,
  ) {
    if (refresh || !session || session.expiresAt <= Date.now())
      setSession(await restoreSession(signal));
    try {
      return await work(session!);
    } catch (error) {
      if (
        !(error instanceof SyncServiceError) ||
        error.code !== 'CSRF_REQUIRED'
      )
        throw error;
      // Another household app can rotate the shared cookie in this browser.
      session = null;
      update({ auth: 'unknown', spaces: [] });
      setSession(await restoreSession(signal));
      return work(session!);
    }
  }

  function schedule(refresh = false, delay = 180) {
    if (
      signal.aborted ||
      !navigator.onLine ||
      (!refresh && view.auth === 'signed-out')
    )
      return;
    refreshQueued ||= refresh;
    if (view.activity) {
      queued = true;
      return;
    }
    clearTimeout(timer);
    timer = setTimeout(
      () => void sync(),
      Math.min(
        2_147_483_647,
        Math.max(delay, Math.max(retryAt, rateLimitUntil) - Date.now()),
      ),
    );
  }

  async function operate(activity: Activity, work: () => Promise<void>) {
    if (signal.aborted || view.activity || !navigator.onLine) return;
    if (Date.now() < rateLimitUntil) {
      update({ error: rateLimited });
      if (activity === 'sync' && view.binding) schedule();
      return;
    }
    clearTimeout(timer);
    update({ activity, error: '' });
    let retry = false;
    try {
      await work();
      failures = retryAt = 0;
    } catch (error) {
      if (signal.aborted) return;
      if (error instanceof SyncServiceError && error.status === 401) {
        setSession(null);
        update({
          error:
            activity === 'sign-in'
              ? 'Incorrect household password. Try again.'
              : view.binding && activity !== 'sign-out'
                ? 'Sign in with the household password to resume sync. Pending changes are saved here.'
                : '',
        });
      } else {
        if (error instanceof SyncServiceError && error.status === 429)
          rateLimitUntil = Date.now() + (error.retryAfter || 60_000);
        retry = activity === 'sync' && !!view.binding && isRetryable(error);
        if (retry)
          retryAt = Date.now() + Math.min(60_000, 1000 * 2 ** failures++);
        if (navigator.onLine) update({ error: message(error, activity) });
      }
    } finally {
      update({ activity: null });
      if (queued || retry) {
        queued = false;
        schedule(refreshQueued);
      }
    }
  }

  async function sync(refresh = false) {
    if (view.activity) return;
    if (Date.now() < Math.max(retryAt, rateLimitUntil)) {
      schedule(refresh);
      return;
    }
    refresh ||= refreshQueued;
    refreshQueued = false;
    await operate('sync', async () => {
      const binding = await db.syncState.get(appConfig.id);
      await withSession(async (current) => {
        if (!binding) {
          update({ spaces: await listSpaces(signal) });
          return;
        }
        if (binding.principalId !== current.principalId)
          throw new SyncSetupError(
            'Sign out and sign in with the household that connected this device.',
          );
        const space = await getSpace(binding.spaceId, signal);
        update({ spaceName: space.name });
        if (space.archived)
          throw new SyncSetupError(
            'This sync space is archived. Ask the household owner to restore it, then select Sync.',
          );
        if (!navigator.locks)
          throw new SyncSetupError(
            'Open Backlog in a browser with Web Locks support to sync. Your data is saved here.',
          );
        const { needsAnotherPass } = await engine.run(
          createPssTransport(current),
          signal,
        );
        if (needsAnotherPass) schedule();
      }, refresh);
    });
  }

  let previousChanges: Set<string> | undefined;
  const subscription = liveQuery(() => readStatus(db)).subscribe({
    next({ status, changes }) {
      update(status);
      // Replica writes and acknowledgements never create a local change ID.
      const prior = previousChanges;
      const localSave = prior && [...changes].some((id) => !prior.has(id));
      previousChanges = changes;
      if (localSave && status.binding) schedule();
    },
    error() {
      update({
        error: 'Could not read sync status. Reload Backlog to try again.',
      });
    },
  });

  const foreground = () => {
    if (document.visibilityState !== 'hidden' && !view.activity)
      schedule(true, 0);
  };
  const connectivity = () => {
    update({ online: navigator.onLine });
    if (navigator.onLine) {
      retryAt = 0;
      schedule(true, 0);
    } else {
      clearTimeout(timer);
    }
  };
  channel?.addEventListener('message', () => schedule(true, 0));
  window.addEventListener('online', connectivity);
  window.addEventListener('offline', connectivity);
  window.addEventListener('focus', foreground);
  window.addEventListener('pageshow', foreground);
  document.addEventListener('visibilitychange', foreground);
  schedule(true, 0);

  return {
    sync() {
      retryAt = 0;
      void sync(true);
    },
    signIn(password: string) {
      void operate('sign-in', async () => {
        setSession(await signIn(password, signal));
        channel?.postMessage('changed');
        schedule();
      });
    },
    signOut() {
      void operate('sign-out', async () => {
        try {
          await withSession((current) => signOut(current, signal));
        } catch (error) {
          if (!(error instanceof SyncServiceError) || error.status !== 401)
            throw error;
        }
        setSession(null);
        queued = refreshQueued = false;
        channel?.postMessage('changed');
      });
    },
    connect(spaceId: string) {
      void operate('connect', async () => {
        await withSession(async (current) => {
          if (!view.spaces.some((space) => space.id === spaceId))
            throw new SyncSetupError('Choose an active sync space.');
          if ((await getSpace(spaceId, signal)).archived)
            throw new SyncSetupError(
              'This sync space was archived. Refresh spaces and choose an active space.',
            );
          signal.throwIfAborted();
          await engine.connect(
            { principalId: current.principalId, spaceId },
            signal,
          );
        });
        schedule();
      });
    },
    stop() {
      lifetime.abort();
      clearTimeout(timer);
      subscription.unsubscribe();
      channel?.close();
      window.removeEventListener('online', connectivity);
      window.removeEventListener('offline', connectivity);
      window.removeEventListener('focus', foreground);
      window.removeEventListener('pageshow', foreground);
      document.removeEventListener('visibilitychange', foreground);
    },
  };
}
