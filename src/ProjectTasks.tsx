import { useId, useRef, useState, type RefObject } from 'react';
import {
  MAX_TASK_DESCRIPTION_LENGTH,
  MAX_TASK_TITLE_LENGTH,
  taskDefaults,
  taskInputSchema,
  taskPriorities,
  taskStatuses,
  taskTypes,
  type Project,
  type Task,
  type TaskInput,
} from './data/model';
import type { TaskRepository } from './data/repository';

type TaskActions = {
  projects: Project[];
  repository: TaskRepository;
  busy: boolean;
  run: (action: () => Promise<string>) => Promise<void>;
};

export function ProjectTasks({
  project,
  tasks,
  emptyText,
  isTaskVisible,
  onTaskLeave,
  ...actions
}: TaskActions & {
  project: Project;
  tasks: Task[];
  emptyText: string;
  isTaskVisible: (task: Task) => boolean;
  onTaskLeave: () => void;
}) {
  const captureTitle = useRef<HTMLInputElement>(null);
  return (
    <div className="project-tasks">
      <TaskForm
        projectId={project.id}
        titleRef={captureTitle}
        busy={actions.busy}
        run={actions.run}
        onSave={async (input) => {
          const task = await actions.repository.create(input);
          return `Added “${task.title}”.`;
        }}
      />
      {tasks.length > 0 ? (
        <ul aria-label="Tasks">
          {tasks.map((task) => (
            <TaskRow
              key={task.id}
              task={task}
              isTaskVisible={isTaskVisible}
              onLeave={onTaskLeave}
              {...actions}
            />
          ))}
        </ul>
      ) : (
        <p className="task-empty">{emptyText}</p>
      )}
    </div>
  );
}

function TaskRow({
  task,
  projects,
  repository,
  busy,
  run,
  onLeave,
  isTaskVisible,
}: TaskActions & {
  task: Task;
  onLeave: () => void;
  isTaskVisible: (task: Task) => boolean;
}) {
  const [editing, setEditing] = useState(false);
  const editButton = useRef<HTMLButtonElement>(null);
  const done = task.status === 'Done';

  function closeEditor() {
    setEditing(false);
    editButton.current?.focus();
  }

  return (
    <li className="task-item">
      <div className="task-row">
        <label className="task-complete">
          <input
            type="checkbox"
            aria-label={`Done: ${task.title}`}
            aria-disabled={busy}
            checked={done}
            onChange={() => {
              if (busy) return;
              void run(async () => {
                const updated = await repository.update(task.id, {
                  status: done ? 'To Do' : 'Done',
                });
                if (!isTaskVisible(updated)) onLeave();
                return done
                  ? `Reopened “${task.title}”.`
                  : `Completed “${task.title}”.`;
              });
            }}
          />
        </label>
        <div className="task-body">
          <h4 className={done ? 'task-done' : undefined}>{task.title}</h4>
          <p>
            {task.type} · {task.priority} · {task.status}
          </p>
          {task.description && (
            <p className="task-description">{task.description}</p>
          )}
        </div>
        <div className="task-actions">
          <button
            className="subtle"
            ref={editButton}
            aria-label={`Edit ${task.title}`}
            aria-expanded={editing}
            aria-disabled={busy}
            onClick={() => {
              if (!busy) setEditing((open) => !open);
            }}
          >
            Edit
          </button>
          <button
            className="subtle"
            aria-label={`Delete ${task.title}`}
            disabled={busy}
            onClick={() => {
              if (!window.confirm(`Delete “${task.title}”?`)) return;
              void run(async () => {
                await repository.delete(task.id);
                onLeave();
                return `Deleted “${task.title}”.`;
              });
            }}
          >
            Delete
          </button>
        </div>
      </div>
      {editing && (
        <TaskForm
          projectId={task.projectId}
          task={task}
          projects={projects}
          busy={busy}
          run={run}
          onCancel={closeEditor}
          onSave={async (input) => {
            const updated = await repository.update(task.id, input);
            if (updated.projectId !== task.projectId) {
              onLeave();
              return `Moved “${updated.title}” to “${projects.find(({ id }) => id === updated.projectId)?.name}”.`;
            }
            if (isTaskVisible(updated)) closeEditor();
            else onLeave();
            return `Saved “${updated.title}”.`;
          }}
        />
      )}
    </li>
  );
}

function TaskForm({
  projectId,
  task,
  projects,
  titleRef,
  busy,
  run,
  onSave,
  onCancel,
}: Pick<TaskActions, 'busy' | 'run'> & {
  projectId: string;
  task?: Task;
  projects?: Project[];
  titleRef?: RefObject<HTMLInputElement | null>;
  onSave: (input: TaskInput) => Promise<string>;
  onCancel?: () => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const optionsId = useId();
  const defaults = task ?? taskDefaults;
  return (
    <form
      className={task ? 'task-form task-editor' : 'task-form'}
      onSubmit={(event) => {
        event.preventDefault();
        const form = event.currentTarget;
        const fields = Object.fromEntries(new FormData(form));
        void run(async () => {
          const message = await onSave(
            taskInputSchema.parse({ projectId, ...fields }),
          );
          if (!task) {
            form.reset();
            setExpanded(false);
            titleRef?.current?.focus();
          }
          return message;
        });
      }}
    >
      <div className={task ? undefined : 'task-capture'}>
        <label>
          <span className={task ? undefined : 'sr-only'}>Task title</span>
          <input
            ref={titleRef}
            name="title"
            placeholder="Task title"
            enterKeyHint={task ? 'done' : 'go'}
            defaultValue={task?.title}
            maxLength={MAX_TASK_TITLE_LENGTH}
            pattern={'\\s*\\S[\\s\\S]*'}
            title="Enter a task title."
            autoFocus={!!task}
            required
          />
        </label>
        {!task && (
          <div className="task-actions">
            <button className="primary" disabled={busy}>
              Add task
            </button>
            <button
              type="button"
              className="subtle"
              aria-expanded={expanded}
              aria-controls={optionsId}
              onClick={() => setExpanded((open) => !open)}
            >
              Details
            </button>
          </div>
        )}
      </div>
      <div className="task-options" id={optionsId} hidden={!task && !expanded}>
        <label>
          Description
          <textarea
            name="description"
            defaultValue={defaults.description}
            maxLength={MAX_TASK_DESCRIPTION_LENGTH}
            rows={3}
          />
        </label>
        <div className="task-fields">
          <TaskSelect
            label="Type"
            name="type"
            options={taskTypes}
            value={defaults.type}
          />
          <TaskSelect
            label="Priority"
            name="priority"
            options={taskPriorities}
            value={defaults.priority}
          />
          <TaskSelect
            label="Status"
            name="status"
            options={taskStatuses}
            value={defaults.status}
          />
          {task && (
            <label>
              Project
              <select name="projectId" defaultValue={projectId}>
                {projects?.map((project) => (
                  <option key={project.id} value={project.id}>
                    {project.name}
                    {project.archivedAt ? ' (archived)' : ''}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
      </div>
      {task && (
        <div className="task-actions">
          <button className="primary" disabled={busy}>
            Save task
          </button>
          <button
            type="button"
            className="subtle"
            onClick={onCancel}
            disabled={busy}
          >
            Cancel
          </button>
        </div>
      )}
    </form>
  );
}

function TaskSelect({
  label,
  name,
  options,
  value,
}: {
  label: string;
  name: string;
  options: readonly string[];
  value: string;
}) {
  return (
    <label>
      {label}
      <select name={name} defaultValue={value}>
        {options.map((option) => (
          <option key={option}>{option}</option>
        ))}
      </select>
    </label>
  );
}
