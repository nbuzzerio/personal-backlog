import { liveQuery } from 'dexie';
import { useEffect, useState, type FormEvent } from 'react';
import { Link, NavLink, Route, Routes, useMatch } from 'react-router-dom';
import { appConfig } from '../config/app';
import { ThemeToggle } from './ThemeToggle';
import { ProjectDashboard } from './ProjectDashboard';
import { AppDatabase } from './data/database';
import {
  ProjectRepository,
  TaskRepository,
  WorkoutRepository,
} from './data/repository';
import {
  exportBackupChunks,
  MAX_BACKUP_BYTES,
  restoreBackup,
} from './data/backup';
import type { Project, Task, Workout } from './data/model';

const db = new AppDatabase();
const repository = new WorkoutRepository(db);
const projectRepository = new ProjectRepository(db);
const taskRepository = new TaskRepository(db);

export function App() {
  const [records, setRecords] = useState<Workout[]>([]);
  const [projectData, setProjectData] = useState<{
    projects: Project[];
    tasks: Task[];
  } | null>(null);
  const [notice, setNotice] = useState('');
  const [backupParts, setBackupParts] = useState<string[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [offline, setOffline] = useState(!navigator.onLine);
  const [updateReady, setUpdateReady] = useState(false);
  const onDashboard = useMatch('/') !== null;
  useEffect(() => {
    const onReadError = (reason: unknown) => setError(String(reason));
    const journal = liveQuery(() => repository.list()).subscribe({
      next: setRecords,
      error: onReadError,
    });
    const dashboard = liveQuery(() =>
      db.transaction('r', [db.projects, db.tasks], async () => {
        const [projects, tasks] = await Promise.all([
          projectRepository.list(),
          taskRepository.list(),
        ]);
        return { projects, tasks };
      }),
    ).subscribe({
      next: setProjectData,
      error: onReadError,
    });
    const connectivity = () => setOffline(!navigator.onLine);
    const update = () => setUpdateReady(true);
    window.addEventListener('online', connectivity);
    window.addEventListener('offline', connectivity);
    window.addEventListener('app-update-ready', update);
    return () => {
      journal.unsubscribe();
      dashboard.unsubscribe();
      window.removeEventListener('online', connectivity);
      window.removeEventListener('offline', connectivity);
      window.removeEventListener('app-update-ready', update);
    };
  }, []);
  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await action();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setBusy(false);
    }
  }
  async function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    await run(async () => {
      await repository.create({
        title: String(data.get('title')),
        minutes: Number(data.get('minutes')),
      });
      form.reset();
      setNotice('Workout saved on this device.');
    });
  }
  function downloadPart(json: string, index: number, count: number) {
    const url = URL.createObjectURL(
      new Blob([json], { type: 'application/json' }),
    );
    const link = document.createElement('a');
    link.href = url;
    link.download = `${appConfig.id}-${JSON.parse(json).exportedAt.replaceAll(':', '-')}-part-${index + 1}-of-${count}.json`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  async function download() {
    await run(async () => {
      const parts = await exportBackupChunks(db);
      setBackupParts(parts);
      if (parts.length === 1) downloadPart(parts[0], 0, 1);
      setNotice(
        parts.length === 1
          ? 'Backup downloaded. Store it somewhere safe.'
          : `Backup prepared in ${parts.length} parts. Download every part below; restore each part on the destination.`,
      );
    });
  }
  const brand = (
    <Link to="/" className="brand">
      <span className="brand-icon" aria-hidden="true">
        {appConfig.displayName[0]}
      </span>
      {appConfig.displayName}
    </Link>
  );
  return (
    <div className="shell">
      <header>
        {onDashboard ? <h1 className="dashboard-brand">{brand}</h1> : brand}
        <div className="header-actions">
          <span className="status">
            <span className="status-dot" />
            {offline ? 'Offline · saved locally' : 'On this device'}
          </span>
          <ThemeToggle />
        </div>
      </header>
      <main>
        {!onDashboard && (
          <div className="intro">
            <div>
              <h1>{appConfig.displayName}</h1>
            </div>
          </div>
        )}
        <nav aria-label="Main">
          <NavLink to="/" end>
            Home
          </NavLink>
          <NavLink to="/sample">Sample journal</NavLink>
          <NavLink to="/settings">Data & backups</NavLink>
        </nav>
        {updateReady && (
          <aside className="notice">
            A new version is ready.{' '}
            <button
              onClick={() =>
                window.dispatchEvent(new Event('app-apply-update'))
              }
            >
              Reload to update
            </button>
          </aside>
        )}
        {notice && (
          <p role="status" className="notice">
            {notice}
          </p>
        )}
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        <Routes>
          <Route
            path="/"
            element={
              <ProjectDashboard
                data={projectData}
                repository={projectRepository}
                taskRepository={taskRepository}
                busy={busy}
                run={(action) => run(async () => setNotice(await action()))}
              />
            }
          />
          <Route
            path="/sample"
            element={
              <div className="journal-grid">
                <section className="card">
                  <div className="eyebrow">SAMPLE JOURNAL</div>
                  <h2>Log a workout</h2>
                  <form onSubmit={(event) => void add(event)}>
                    <label htmlFor="title">What did you do?</label>
                    <input
                      id="title"
                      name="title"
                      placeholder="Evening walk, strength, yoga…"
                      required
                      maxLength={120}
                    />
                    <label htmlFor="minutes">Duration in minutes</label>
                    <input
                      id="minutes"
                      name="minutes"
                      type="number"
                      min="1"
                      max="1440"
                      defaultValue="30"
                      required
                    />
                    <button className="primary" disabled={busy}>
                      Save workout <span aria-hidden="true">↗</span>
                    </button>
                  </form>
                  <p className="fine">
                    Stored privately in your browser. No account needed.
                  </p>
                </section>
                <section className="activity">
                  <div className="section-title">
                    <h2>Your journal</h2>
                    <span>
                      {records.reduce((sum, item) => sum + item.minutes, 0)} min
                      total
                    </span>
                  </div>
                  {records.length === 0 ? (
                    <div className="empty">
                      <span aria-hidden="true">↗</span>
                      <h3>Start where you are.</h3>
                      <p>
                        Your first workout is a good one.
                        <br />
                        Add it here and build from there.
                      </p>
                    </div>
                  ) : (
                    <ul>
                      {records.map((record) => (
                        <li key={record.id}>
                          <div>
                            <h3>{record.title}</h3>
                            <p>
                              {new Date(record.createdAt).toLocaleDateString(
                                undefined,
                                { month: 'short', day: 'numeric' },
                              )}{' '}
                              <span>· {record.minutes} min</span>
                            </p>
                          </div>
                          <button
                            className="subtle"
                            disabled={busy}
                            aria-label={`Delete ${record.title}`}
                            onClick={() => {
                              if (
                                window.confirm(
                                  `Delete “${record.title}”? A deletion marker will remain in backups.`,
                                )
                              )
                                void run(async () => {
                                  await repository.delete(record.id);
                                  setNotice('Workout deleted.');
                                });
                            }}
                          >
                            Delete
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              </div>
            }
          />
          <Route
            path="/settings"
            element={
              <section className="card data-card">
                <div className="eyebrow">KEEP A COPY</div>
                <h2>Your data, in your hands.</h2>
                <p>
                  Browser storage can be cleared or evicted. Export regularly,
                  especially before changing browsers or devices. Backups
                  include active and archived projects, their tasks, journal
                  records, and deletion markers. Backups use plain JSON.
                </p>
                <button
                  className="primary"
                  onClick={() => void download()}
                  disabled={busy}
                >
                  Download JSON backup <span aria-hidden="true">↓</span>
                </button>
                {backupParts.length > 1 && (
                  <div aria-label="Backup parts">
                    {backupParts.map((part, index) => (
                      <button
                        key={index}
                        className="subtle"
                        onClick={() =>
                          downloadPart(part, index, backupParts.length)
                        }
                      >
                        Download part {index + 1} of {backupParts.length}
                      </button>
                    ))}
                  </div>
                )}
                <hr />
                <h3>Restore a backup</h3>
                <p>
                  Valid records merge with this device. Existing data stays in
                  place; conflicts are reported and deleted entries stay
                  deleted.
                </p>
                <label htmlFor="backup">
                  Choose a JSON backup (up to 10 MiB)
                </label>
                <input
                  id="backup"
                  type="file"
                  accept="application/json,.json"
                  disabled={busy}
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    event.target.value = '';
                    if (file)
                      void run(async () => {
                        if (file.size > MAX_BACKUP_BYTES)
                          throw new Error('Backup exceeds 10 MiB');
                        const result = await restoreBackup(
                          db,
                          await file.text(),
                        );
                        setNotice(
                          `Restore complete: ${result.inserted} added, ${result.updated} updated, ${result.skipped} unchanged, ${result.conflicts.length} conflicts.${result.conflicts.length ? ` Kept local records: ${result.conflicts.join(', ')}` : ''}`,
                        );
                      });
                  }}
                />
                <p className="fine">
                  Sync is disabled. No data is sent to a server.
                </p>
              </section>
            }
          />
          <Route
            path="*"
            element={
              <section className="card">
                <h2>Page not found</h2>
                <Link to="/">Return home</Link>
              </section>
            }
          />
        </Routes>
      </main>
      <footer>
        <span>{appConfig.displayName}</span>
      </footer>
    </div>
  );
}
