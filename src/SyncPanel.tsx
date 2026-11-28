import { useEffect, useId, useRef, useState } from 'react';
import type { AppDatabase } from './data/database';
import {
  initialSyncView,
  startBacklogSync,
  type SyncView,
} from './data/sync-client';

function connectionStatus(view: SyncView) {
  if (!view.online) return 'Offline · saved locally';
  if (view.activity === 'sign-in') return 'Signing in…';
  if (view.activity === 'sign-out') return 'Signing out…';
  if (view.activity === 'connect') return 'Connecting…';
  if (view.activity === 'sync')
    return view.binding ? 'Syncing…' : 'Checking session…';
  if (view.binding && view.auth === 'signed-out') return 'Sign in required';
  if (view.binding && (view.error || view.conflicts || view.deferred))
    return 'Needs attention';
  if (view.binding)
    return view.pending || !view.binding.lastSuccessAt
      ? 'Changes pending'
      : 'Synced';
  return view.auth === 'signed-in' ? 'Choose a space' : 'On this device';
}

export function SyncPanel({ db }: { db: AppDatabase }) {
  const [view, setView] = useState(initialSyncView);
  const [open, setOpen] = useState(false);
  const [spaceId, setSpaceId] = useState('');
  const details = useId();
  const client = useRef<ReturnType<typeof startBacklogSync>>(null);

  useEffect(() => {
    const started = startBacklogSync(db, setView);
    client.current = started;
    return () => {
      client.current = null;
      started.stop();
    };
  }, [db]);

  const disabled = !view.online || view.activity !== null;
  const signedIn = view.auth === 'signed-in';
  const lastSuccess = view.binding?.lastSuccessAt;
  const selectedSpace = view.spaces.find((space) => space.id === spaceId);

  return (
    <section className="sync-panel" aria-label="Household synchronization">
      <div className="sync-bar">
        <button
          className="sync-disclosure"
          type="button"
          aria-expanded={open}
          aria-controls={details}
          onClick={() => setOpen(!open)}
        >
          <span aria-hidden="true">{open ? '▾' : '▸'}</span> Household sync
        </button>
        <span className="sync-state" aria-live="polite">
          {connectionStatus(view)}
        </span>
        {view.binding && (
          <button
            className="sync-button"
            type="button"
            disabled={disabled || view.auth === 'signed-out'}
            onClick={() => client.current?.sync()}
          >
            Sync
          </button>
        )}
      </div>
      <div className="sync-details" id={details} hidden={!open}>
        <dl className="sync-metrics">
          {view.spaceName && (
            <div>
              <dt>Sync space</dt>
              <dd>{view.spaceName}</dd>
            </div>
          )}
          <div>
            <dt>Pending changes</dt>
            <dd data-testid="pending-changes">{view.pending ?? '—'}</dd>
          </div>
          <div>
            <dt>Last successful sync</dt>
            <dd>
              {lastSuccess ? (
                <time dateTime={lastSuccess}>
                  {new Date(lastSuccess).toLocaleString(undefined, {
                    dateStyle: 'medium',
                    timeStyle: 'short',
                  })}
                </time>
              ) : (
                'Never'
              )}
            </dd>
          </div>
        </dl>
        {view.error && (
          <p className="error" role="alert">
            {view.error}
          </p>
        )}
        {(view.conflicts > 0 || view.deferred > 0) && (
          <p className="notice">
            {view.conflicts > 0 &&
              `${view.conflicts} ${view.conflicts === 1 ? 'record needs' : 'records need'} review. Keep a JSON backup and ask the household owner to review the affected records. `}
            {view.deferred > 0 &&
              'Some shared tasks are waiting for their projects. Select Sync after the projects are available.'}
          </p>
        )}
        {!view.online && (
          <p>
            {view.binding && signedIn
              ? 'Keep working offline. Sync will resume when you reconnect.'
              : 'Keep working offline. Changes are saved on this device.'}
          </p>
        )}
        {!signedIn && (
          <form
            className="sync-form"
            onSubmit={(event) => {
              event.preventDefault();
              const form = event.currentTarget;
              const password = String(new FormData(form).get('password'));
              form.reset();
              client.current?.signIn(password);
            }}
          >
            <label>
              Household password
              <input
                name="password"
                type="password"
                autoComplete="current-password"
                required
                disabled={disabled}
              />
            </label>
            <button className="sync-button" disabled={disabled}>
              Sign in
            </button>
          </form>
        )}
        {signedIn && !view.binding && (
          <>
            <p>
              Choose where to sync this device’s projects, tasks, and journal
              entries.
            </p>
            <form
              className="sync-form"
              onSubmit={(event) => {
                event.preventDefault();
                if (selectedSpace) client.current?.connect(selectedSpace.id);
              }}
            >
              <label>
                Sync space
                <select
                  value={selectedSpace?.id ?? ''}
                  onChange={(event) => setSpaceId(event.target.value)}
                  disabled={disabled || view.spaces.length === 0}
                >
                  <option value="">Choose a space</option>
                  {view.spaces.map((space) => (
                    <option key={space.id} value={space.id}>
                      {space.name} ({space.kind})
                    </option>
                  ))}
                </select>
              </label>
              <button
                className="sync-button"
                disabled={disabled || !selectedSpace}
              >
                Connect &amp; sync
              </button>
            </form>
            {view.online &&
              !view.activity &&
              view.spaces.length === 0 &&
              !view.error && (
                <p>
                  Ask the household owner for an active space, then refresh.
                </p>
              )}
            <button
              className="subtle"
              type="button"
              disabled={disabled}
              onClick={() => client.current?.sync()}
            >
              Refresh spaces
            </button>
          </>
        )}
        {view.auth === 'unknown' && view.error && !view.binding && (
          <button
            className="subtle"
            type="button"
            disabled={disabled}
            onClick={() => client.current?.sync()}
          >
            Retry session check
          </button>
        )}
        {signedIn && (
          <button
            className="subtle"
            type="button"
            disabled={disabled}
            onClick={() => client.current?.signOut()}
          >
            Sign out
          </button>
        )}
      </div>
    </section>
  );
}
