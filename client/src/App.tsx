import { useCallback, useEffect, useReducer, useState } from 'react';
import { toast } from 'sonner';
import { MenuIcon } from 'lucide-react';
import { Button } from './components/ui/button.tsx';
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from './components/ui/dialog.tsx';
import type { AgentInfo, CreateTaskRequest, OutputEntry, Run, RunSummary, ServerConfig, Task, TaskWithRuns } from '@aggregator/contracts';
import { api, connectLive } from './api.ts';
import { useTheme } from './lib/theme.ts';
import { TooltipProvider } from './components/ui/tooltip.tsx';
import { Toaster } from './components/ui/sonner.tsx';
import Sidebar from './components/Sidebar.tsx';
import Composer from './components/Composer.tsx';
import TaskView from './components/TaskView.tsx';
import { navigate, usePath } from './lib/router.tsx';

interface State {
  tasks: Record<string, TaskWithRuns>;
  /** Full output for runs whose task has been opened. */
  outputs: Record<string, OutputEntry[]>;
}

type Action =
  | { type: 'tasks:set'; tasks: TaskWithRuns[] }
  | { type: 'task:upsert'; task: Task | TaskWithRuns }
  | { type: 'task:loaded'; task: TaskWithRuns<Run> }
  | { type: 'task:deleted'; id: string }
  | { type: 'run'; run: RunSummary }
  | { type: 'output'; runId: string; entries: OutputEntry[] };

function upsertRun(task: TaskWithRuns, run: RunSummary): TaskWithRuns {
  const runs = [...task.runs];
  const i = runs.findIndex((r) => r.id === run.id);
  if (i >= 0) runs[i] = run;
  else runs.push(run);
  return { ...task, runs };
}

function reducer(state: State, action: Action): State {
  switch (action.type) {
    case 'tasks:set':
      return { ...state, tasks: Object.fromEntries(action.tasks.map((t) => [t.id, t])) };
    case 'task:upsert': {
      const prev = state.tasks[action.task.id];
      const runs = prev?.runs ?? ('runs' in action.task ? action.task.runs : []);
      return { ...state, tasks: { ...state.tasks, [action.task.id]: { ...prev, ...action.task, runs } } };
    }
    case 'task:loaded': {
      const { runs, ...task } = action.task;
      const outputs = { ...state.outputs };
      for (const r of runs) outputs[r.id] = r.output;
      const summaries = runs.map(({ output, ...r }): RunSummary => ({ ...r, outputCount: output.length }));
      return { tasks: { ...state.tasks, [task.id]: { ...task, runs: summaries } }, outputs };
    }
    case 'task:deleted': {
      const tasks = { ...state.tasks };
      delete tasks[action.id];
      return { ...state, tasks };
    }
    case 'run': {
      const task = state.tasks[action.run.taskId];
      if (!task) return state;
      const isNew = !task.runs.some((r) => r.id === action.run.id);
      // A brand-new run (rerun/handoff) of a loaded task starts with empty output we can stream into.
      const outputs = isNew && !state.outputs[action.run.id] ? { ...state.outputs, [action.run.id]: [] } : state.outputs;
      return { tasks: { ...state.tasks, [task.id]: upsertRun(task, action.run) }, outputs };
    }
    case 'output': {
      const existing = state.outputs[action.runId];
      if (!existing) return state; // not loaded yet; fetched when the task is opened
      return { ...state, outputs: { ...state.outputs, [action.runId]: [...existing, ...action.entries] } };
    }
  }
}

const notifyError = (e: unknown) => toast.error((e as Error).message ?? String(e));

export default function App() {
  const [state, dispatch] = useReducer(reducer, { tasks: {}, outputs: {} });
  const [agents, setAgents] = useState<AgentInfo[]>([]);
  const [config, setConfig] = useState<ServerConfig>({ defaultCwd: '', home: '', ghAvailable: false });
  // The open task lives in the URL (/app/t/<id>) so it survives reloads and can be linked.
  const path = usePath();
  const selected = path.match(/^\/app\/t\/([^/]+)/)?.[1] ?? null;
  const setSelected = useCallback((id: string | null) => navigate(id ? `/app/t/${id}` : '/app'), []);
  const [connected, setConnected] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const theme = useTheme();

  const loadAgents = useCallback((refresh?: boolean) => {
    return api.agents(refresh).then(setAgents).catch(notifyError);
  }, []);

  useEffect(() => {
    void loadAgents();
    api.config().then(setConfig).catch(() => {});
    return connectLive(
      (event) => {
        switch (event.type) {
          case 'task': return dispatch({ type: 'task:upsert', task: event.payload });
          case 'task:deleted': return dispatch({ type: 'task:deleted', id: event.payload.id });
          case 'run': return dispatch({ type: 'run', run: event.payload });
          case 'output': return dispatch({ type: 'output', runId: event.payload.runId, entries: event.payload.entries });
          case 'hello': return undefined;
        }
      },
      (ok) => {
        setConnected(ok);
        // (Re)sync after connecting in case we missed events.
        if (ok) api.tasks().then((tasks) => dispatch({ type: 'tasks:set', tasks })).catch(notifyError);
      },
    );
  }, [loadAgents]);

  // Load full output whenever a task is opened (and again after reconnecting).
  useEffect(() => {
    if (!selected || !connected) return;
    api.task(selected)
      .then((task) => dispatch({ type: 'task:loaded', task }))
      .catch((e: unknown) => {
        // A stale or deleted link falls back to a new task.
        if (/not found|404/i.test(String((e as Error).message))) {
          navigate('/app', { replace: true });
          toast.error('That task no longer exists');
        } else notifyError(e);
      });
  }, [selected, connected]);

  // "N" starts a new task (when not typing).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (e.key.toLowerCase() !== 'n' || e.ctrlKey || e.metaKey || e.altKey) return;
      if (el.closest('input, textarea, [contenteditable], [role=dialog], [role=menu]')) return;
      e.preventDefault();
      setSelected(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [setSelected]);

  const tasks =Object.values(state.tasks).sort((a, b) => b.createdAt - a.createdAt);
  const task = selected ? state.tasks[selected] : undefined;

  const launch = async (body: CreateTaskRequest) => {
    const created = await api.createTask(body);
    dispatch({ type: 'task:upsert', task: created });
    setSelected(created.id);
  };

  const remove = async (id: string) => {
    await api.deleteTask(id);
    dispatch({ type: 'task:deleted', id });
    if (selected === id) setSelected(null);
    toast.success('Task deleted');
  };

  return (
    <TooltipProvider>
      <div className="flex h-dvh overflow-hidden">
        <Sidebar
          tasks={tasks}
          agents={agents}
          selected={selected}
          connected={connected}
          theme={theme}
          onSelect={setSelected}
          onNew={() => setSelected(null)}
          onRefreshAgents={() => loadAgents(true)}
        />
        <main className="relative flex min-w-0 flex-1 flex-col overflow-hidden">
          <div className="flex h-12 shrink-0 items-center gap-2 border-b px-3 md:hidden">
            <Dialog open={menuOpen} onOpenChange={setMenuOpen}>
              <DialogTrigger asChild>
                <Button variant="ghost" size="icon-sm" aria-label="Open menu">
                  <MenuIcon />
                </Button>
              </DialogTrigger>
              <DialogContent className="top-0 left-0 h-dvh max-w-72 translate-x-0 translate-y-0 rounded-none border-0 border-r p-0 data-[state=closed]:slide-out-to-left data-[state=open]:slide-in-from-left data-[state=closed]:zoom-out-100 data-[state=open]:zoom-in-100 sm:max-w-72">
                <DialogTitle className="sr-only">Menu</DialogTitle>
                <Sidebar
                  className="flex w-full border-r-0"
                  tasks={tasks}
                  agents={agents}
                  selected={selected}
                  connected={connected}
                  theme={theme}
                  onSelect={(id) => { setSelected(id); setMenuOpen(false); }}
                  onNew={() => { setSelected(null); setMenuOpen(false); }}
                  onRefreshAgents={() => loadAgents(true)}
                />
              </DialogContent>
            </Dialog>
            <span className="truncate text-sm font-medium">{task?.title ?? 'New task'}</span>
          </div>
          <div className="min-h-0 flex-1">
          {task ? (
            <TaskView
              key={task.id}
              task={task}
              outputs={state.outputs}
              agents={agents}
              config={config}
              onDelete={() => remove(task.id).catch(notifyError)}
            />
          ) : (
            <Composer key="composer" agents={agents} defaultCwd={config.defaultCwd} onLaunch={launch} />
          )}
          </div>
        </main>
      </div>
      <Toaster theme={theme.resolved} position="bottom-right" />
    </TooltipProvider>
  );
}
