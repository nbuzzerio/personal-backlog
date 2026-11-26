import { useEffect, useId, useRef, useState } from 'react';
import { appConfig } from '../config/app';
import {
  MAX_PROJECT_NAME_LENGTH,
  taskPriorities,
  taskStatuses,
  taskTypes,
  type Project,
  type Task,
} from './data/model';
import type { ProjectRepository, TaskRepository } from './data/repository';
import { ProjectTasks } from './ProjectTasks';

type ProjectActions = {
  repository: ProjectRepository;
  taskRepository: TaskRepository;
  busy: boolean;
  run: (action: () => Promise<string>) => Promise<void>;
};

const preferenceKey = `${appConfig.id}:dashboard`;
const sortOptions = ['Oldest first', 'Newest first', 'Priority'] as const;
type Sort = (typeof sortOptions)[number];
type Preferences = { collapsed: string[]; hideDone: boolean; sort: Sort };
const defaults: Preferences = {
  collapsed: [],
  hideDone: true,
  sort: 'Oldest first',
};

function readPreferences(): Preferences {
  try {
    const saved = JSON.parse(localStorage.getItem(preferenceKey) ?? 'null');
    if (saved && typeof saved === 'object') {
      return {
        collapsed: Array.isArray(saved.collapsed)
          ? saved.collapsed.filter((id: unknown) => typeof id === 'string')
          : defaults.collapsed,
        hideDone:
          typeof saved.hideDone === 'boolean'
            ? saved.hideDone
            : defaults.hideDone,
        sort: sortOptions.includes(saved.sort) ? saved.sort : defaults.sort,
      };
    }
  } catch {
    // Use defaults if preferences are unavailable or unreadable.
  }
  return defaults;
}

export function ProjectDashboard({
  data,
  ...actions
}: ProjectActions & { data: { projects: Project[]; tasks: Task[] } | null }) {
  const [adding, setAdding] = useState(false);
  const [viewArchived, setViewArchived] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [priority, setPriority] = useState('');
  const [type, setType] = useState('');
  const [preferences, setPreferences] = useState(readPreferences);
  const addButton = useRef<HTMLButtonElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const activeButton = useRef<HTMLButtonElement>(null);
  const archiveButton = useRef<HTMLButtonElement>(null);
  const filtersId = useId();
  const query = search.trim().toLowerCase();
  const filtering = Boolean(query || status || priority || type);
  const { collapsed, hideDone, sort } = preferences;

  useEffect(() => {
    try {
      localStorage.setItem(preferenceKey, JSON.stringify(preferences));
    } catch {
      // Preferences still work for the current visit when storage is unavailable.
    }
  }, [preferences]);

  function matchesTask(task: Task, projectMatches: boolean) {
    return (
      (!hideDone || task.status !== 'Done') &&
      (!status || task.status === status) &&
      (!priority || task.priority === priority) &&
      (!type || task.type === type) &&
      (projectMatches ||
        task.title.toLowerCase().includes(query) ||
        task.description.toLowerCase().includes(query))
    );
  }

  function compareTasks(a: Task, b: Task) {
    const byCreation = a.createdAt.localeCompare(b.createdAt);
    if (sort === 'Priority') {
      const byPriority =
        taskPriorities.indexOf(b.priority) - taskPriorities.indexOf(a.priority);
      if (byPriority) return byPriority;
    }
    return (
      (sort === 'Newest first' ? -byCreation : byCreation) ||
      a.id.localeCompare(b.id)
    );
  }

  const tasksByProject = new Map<string, Task[]>();
  for (const task of data?.tasks ?? []) {
    const group = tasksByProject.get(task.projectId);
    if (group) group.push(task);
    else tasksByProject.set(task.projectId, [task]);
  }

  const results = (data?.projects ?? []).flatMap((project) => {
    const allTasks = tasksByProject.get(project.id) ?? [];
    const projectMatches =
      Boolean(query) && project.name.toLowerCase().includes(query);
    const isTaskVisible = (task: Task) => matchesTask(task, projectMatches);
    const tasks = allTasks.filter(isTaskVisible).sort(compareTasks);
    if (filtering && !projectMatches && tasks.length === 0) return [];
    const emptyText =
      allTasks.length === 0
        ? 'No tasks yet.'
        : filtering
          ? 'No tasks match.'
          : 'All tasks are done. Turn off Hide Done to see them.';
    return [{ project, tasks, isTaskVisible, emptyText }];
  });
  const active = results.filter(({ project }) => project.archivedAt === null);
  const archived = results.filter(({ project }) => project.archivedAt !== null);
  const visible = viewArchived ? archived : active;

  function clearFilters() {
    setSearch('');
    setStatus('');
    setPriority('');
    setType('');
    searchInput.current?.focus();
  }

  function closeAddForm() {
    setAdding(false);
    addButton.current?.focus();
  }

  return (
    <section className="project-dashboard" aria-labelledby="projects-heading">
      <div className="project-toolbar">
        <h2 id="projects-heading">Projects</h2>
        <button
          className="primary"
          ref={addButton}
          aria-expanded={adding}
          onClick={() => setAdding((open) => !open)}
        >
          <span aria-hidden="true">+</span> Add Project
        </button>
      </div>
      <div className="project-list">
        {adding && (
          <ProjectNameForm
            initialName=""
            submitLabel="Create Project"
            busy={actions.busy}
            onCancel={closeAddForm}
            onSubmit={(name) =>
              void actions.run(async () => {
                const project = await actions.repository.create(name);
                setViewArchived(false);
                closeAddForm();
                return `Created “${project.name}”.`;
              })
            }
          />
        )}
        <div
          className="dashboard-controls"
          role="search"
          aria-label="Projects and tasks"
        >
          <label className="dashboard-search">
            Search
            <input
              ref={searchInput}
              type="search"
              placeholder="Project, task, or description"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </label>
          <div className="dashboard-filter-actions">
            <button
              type="button"
              className="dashboard-filter-toggle"
              aria-expanded={filtersOpen}
              aria-controls={filtersId}
              onClick={() => setFiltersOpen((open) => !open)}
            >
              Filter &amp; sort
            </button>
            <label className="dashboard-hide">
              <input
                type="checkbox"
                checked={hideDone}
                onChange={(event) => {
                  const checked = event.target.checked;
                  if (checked && status === 'Done') setStatus('');
                  setPreferences((current) => ({
                    ...current,
                    hideDone: checked,
                  }));
                }}
              />
              Hide Done
            </label>
            {filtering && (
              <button type="button" className="subtle" onClick={clearFilters}>
                Clear filters
              </button>
            )}
          </div>
          <div
            className="dashboard-filters"
            id={filtersId}
            data-open={filtersOpen}
          >
            <DashboardSelect
              label="Status"
              options={taskStatuses}
              value={status}
              all="All statuses"
              onChange={(value) => {
                setStatus(value);
                if (value === 'Done')
                  setPreferences((current) => ({
                    ...current,
                    hideDone: false,
                  }));
              }}
            />
            <DashboardSelect
              label="Priority"
              options={taskPriorities}
              value={priority}
              all="All priorities"
              onChange={setPriority}
            />
            <DashboardSelect
              label="Type"
              options={taskTypes}
              value={type}
              all="All types"
              onChange={setType}
            />
            <label>
              Sort by
              <select
                value={sort}
                onChange={(event) => {
                  const next = sortOptions.find(
                    (option) => option === event.target.value,
                  );
                  if (next)
                    setPreferences((current) => ({ ...current, sort: next }));
                }}
              >
                {sortOptions.map((option) => (
                  <option key={option}>{option}</option>
                ))}
              </select>
            </label>
          </div>
        </div>
        <div className="dashboard-views" role="group" aria-label="Project view">
          <button
            type="button"
            ref={activeButton}
            aria-pressed={!viewArchived}
            onClick={() => setViewArchived(false)}
          >
            Active projects
          </button>
          <button
            type="button"
            ref={archiveButton}
            aria-pressed={viewArchived}
            onClick={() => setViewArchived(true)}
          >
            Archived projects ({archived.length})
          </button>
        </div>
        <p className="sr-only" aria-live="polite">
          {data &&
            `${visible.length} ${viewArchived ? 'archived' : 'active'} projects, ${visible.reduce((count, { tasks }) => count + tasks.length, 0)} matching tasks.`}
        </p>
        {data && visible.length === 0 && (
          <div className="card project-empty">
            <p>
              {filtering
                ? `No ${viewArchived ? 'archived' : 'active'} projects match.`
                : viewArchived
                  ? 'No archived projects.'
                  : archived.length
                    ? 'No active projects.'
                    : 'No projects yet.'}
            </p>
          </div>
        )}
        {visible.map(({ project, tasks, isTaskVisible, emptyText }) => (
          <ProjectSection
            key={project.id}
            project={project}
            projects={data?.projects ?? []}
            tasks={tasks}
            emptyText={emptyText}
            isTaskVisible={isTaskVisible}
            expanded={!collapsed.includes(project.id)}
            onToggle={() =>
              setPreferences((current) => ({
                ...current,
                collapsed: current.collapsed.includes(project.id)
                  ? current.collapsed.filter((id) => id !== project.id)
                  : [...current.collapsed, project.id],
              }))
            }
            onTaskLeave={
              filtering ? () => searchInput.current?.focus() : undefined
            }
            onArchiveChange={() =>
              (viewArchived ? activeButton : archiveButton).current?.focus()
            }
            {...actions}
          />
        ))}
      </div>
    </section>
  );
}

function DashboardSelect({
  label,
  options,
  value,
  all,
  onChange,
}: {
  label: string;
  options: readonly string[];
  value: string;
  all: string;
  onChange: (value: string) => void;
}) {
  return (
    <label>
      {label}
      <select value={value} onChange={(event) => onChange(event.target.value)}>
        <option value="">{all}</option>
        {options.map((option) => (
          <option key={option}>{option}</option>
        ))}
      </select>
    </label>
  );
}

function ProjectSection({
  project,
  projects,
  tasks,
  repository,
  taskRepository,
  busy,
  run,
  expanded,
  emptyText,
  isTaskVisible,
  onToggle,
  onTaskLeave,
  onArchiveChange,
}: ProjectActions & {
  project: Project;
  projects: Project[];
  tasks: Task[];
  expanded: boolean;
  emptyText: string;
  isTaskVisible: (task: Task) => boolean;
  onToggle: () => void;
  onTaskLeave?: () => void;
  onArchiveChange: () => void;
}) {
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const projectButton = useRef<HTMLButtonElement>(null);
  const settingsButton = useRef<HTMLButtonElement>(null);
  const headingId = useId();
  const settingsId = useId();
  const panelId = useId();
  const archived = project.archivedAt !== null;
  const date = project.archivedAt ?? project.createdAt;

  function closeRenameForm() {
    setEditing(false);
    settingsButton.current?.focus();
  }

  return (
    <section className="card project-section" aria-labelledby={headingId}>
      <div className="project-heading">
        <h3 id={headingId}>
          <button
            type="button"
            className="project-disclosure"
            ref={projectButton}
            aria-expanded={expanded}
            aria-controls={panelId}
            aria-describedby={`${headingId}-count`}
            onClick={onToggle}
          >
            {project.name}
          </button>
        </h3>
        <span className="project-task-count" id={`${headingId}-count`}>
          {tasks.length} {tasks.length === 1 ? 'task' : 'tasks'}
        </span>
        <button
          type="button"
          className="subtle project-settings"
          ref={settingsButton}
          hidden={!expanded}
          aria-expanded={settingsOpen}
          aria-controls={settingsId}
          onClick={() => setSettingsOpen((open) => !open)}
        >
          Project settings
        </button>
      </div>
      <div id={panelId} hidden={!expanded}>
        <div className="project-panel" id={settingsId} hidden={!settingsOpen}>
          <div className="project-meta">
            <p>
              {archived ? 'Archived' : 'Created'}{' '}
              <time dateTime={date}>
                {new Date(date).toLocaleDateString(undefined, {
                  year: 'numeric',
                  month: 'short',
                  day: 'numeric',
                })}
              </time>
            </p>
            <div className="project-actions">
              {!archived && (
                <button
                  className="subtle"
                  disabled={busy}
                  aria-expanded={editing}
                  onClick={() => setEditing((open) => !open)}
                >
                  Rename
                </button>
              )}
              <button
                className="subtle"
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    if (archived) {
                      await repository.restore(project.id);
                      onArchiveChange();
                      return `Restored “${project.name}”.`;
                    }
                    await repository.archive(project.id);
                    onArchiveChange();
                    return `Archived “${project.name}”.`;
                  })
                }
              >
                {archived ? 'Restore' : 'Archive'}
              </button>
            </div>
          </div>
          {editing && !archived && (
            <ProjectNameForm
              initialName={project.name}
              submitLabel="Save Name"
              busy={busy}
              onCancel={closeRenameForm}
              onSubmit={(name) =>
                void run(async () => {
                  const renamed = await repository.rename(project.id, name);
                  closeRenameForm();
                  return `Saved project name “${renamed.name}”.`;
                })
              }
            />
          )}
        </div>
        <ProjectTasks
          project={project}
          projects={projects}
          tasks={tasks}
          emptyText={emptyText}
          isTaskVisible={isTaskVisible}
          onTaskLeave={onTaskLeave ?? (() => projectButton.current?.focus())}
          repository={taskRepository}
          busy={busy}
          run={run}
        />
      </div>
    </section>
  );
}

function ProjectNameForm({
  initialName,
  submitLabel,
  busy,
  onCancel,
  onSubmit,
}: {
  initialName: string;
  submitLabel: string;
  busy: boolean;
  onCancel: () => void;
  onSubmit: (name: string) => void;
}) {
  const nameId = useId();
  return (
    <form
      className="project-form"
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit(String(new FormData(event.currentTarget).get('name')));
      }}
    >
      <label htmlFor={nameId}>Project name</label>
      <input
        id={nameId}
        name="name"
        defaultValue={initialName}
        maxLength={MAX_PROJECT_NAME_LENGTH}
        pattern={'\\s*\\S[\\s\\S]*'}
        title="Enter a project name."
        autoFocus
        required
      />
      <div className="project-actions">
        <button className="primary" disabled={busy}>
          {submitLabel}
        </button>
        <button
          type="button"
          className="subtle"
          disabled={busy}
          onClick={onCancel}
        >
          Cancel
        </button>
      </div>
    </form>
  );
}
