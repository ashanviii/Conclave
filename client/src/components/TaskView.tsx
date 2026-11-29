import { useState } from 'react';
import { EyeIcon, FolderIcon, GitBranchIcon, HandIcon, LayoutGridIcon, MoreHorizontalIcon, Rows3Icon, ScrollTextIcon, Trash2Icon, ZapIcon } from 'lucide-react';
import type { AgentInfo, OutputEntry, ServerConfig, TaskWithRuns } from '@aggregator/contracts';
import { Button } from '@/components/ui/button';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { Tip } from '@/components/ui/tooltip';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { CopyButton } from '@/components/copy-button';
import RunPanel from './RunPanel.tsx';
import { ACTIVE, loadPref, savePref, timeAgo } from '@/lib/format';
import { cn } from '@/lib/utils';

const MODE = {
  plan: { label: 'Read-only', icon: EyeIcon },
  ask: { label: 'Ask me', icon: HandIcon },
  edit: { label: 'Auto-edit', icon: ZapIcon },
} as const;

interface Props {
  task: TaskWithRuns;
  outputs: Record<string, OutputEntry[]>;
  agents: AgentInfo[];
  config: ServerConfig;
  onDelete: () => void;
}

export default function TaskView({ task, outputs, agents, config, onDelete }: Props) {
  const [showPrompt, setShowPrompt] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [layout, setLayout] = useState<'grid' | 'stack'>(() => loadPref('aa.layout', 'grid'));
  const running = task.runs.filter((r) => ACTIVE.has(r.status)).length;
  const mode = MODE[task.mode];

  return (
    <div className="flex h-full flex-col">
      <header className="flex h-14 shrink-0 items-center gap-3 border-b px-5">
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-sm font-medium">{task.title}</h1>
          <div className="text-muted-foreground flex min-w-0 items-center gap-3 text-xs">
            <span className="inline-flex items-center gap-1">
              <mode.icon className="size-3" />
              {mode.label}
            </span>
            {task.isolate && (
              <span className="inline-flex items-center gap-1">
                <GitBranchIcon className="size-3" />
                Worktrees
              </span>
            )}
            <Tip content={task.cwd}>
              <span className="inline-flex min-w-0 items-center gap-1">
                <FolderIcon className="size-3 shrink-0" />
                <span className="truncate font-mono">{task.cwd.split(/[\\/]/).filter(Boolean).at(-1)}</span>
              </span>
            </Tip>
            <span className="hidden shrink-0 sm:inline">
              {timeAgo(task.createdAt)}
              {running > 0 && <span className="text-info"> · {running} running</span>}
            </span>
          </div>
        </div>

        <ToggleGroup
          type="single"
          value={layout}
          onValueChange={(v) => {
            if (!v) return;
            setLayout(v as 'grid' | 'stack');
            savePref('aa.layout', v);
          }}
          className="hidden sm:inline-flex"
        >
          <ToggleGroupItem value="grid" aria-label="Side by side"><LayoutGridIcon /></ToggleGroupItem>
          <ToggleGroupItem value="stack" aria-label="Stacked"><Rows3Icon /></ToggleGroupItem>
        </ToggleGroup>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon-sm" aria-label="Task options">
              <MoreHorizontalIcon />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-48">
            <DropdownMenuItem onSelect={() => setShowPrompt((s) => !s)}>
              <ScrollTextIcon />
              {showPrompt ? 'Hide prompt' : 'Show prompt'}
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => void navigator.clipboard?.writeText(task.cwd)}>
              <FolderIcon />
              Copy folder path
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" onSelect={() => setConfirmDelete(true)}>
              <Trash2Icon />
              Delete task
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </header>

      {showPrompt && (
        <div className="animate-in fade-in slide-in-from-top-1 bg-muted/30 group relative border-b px-5 py-3 duration-200">
          <p className="max-h-40 overflow-y-auto pr-8 text-sm whitespace-pre-wrap">{task.prompt}</p>
          <CopyButton text={task.prompt} className="absolute top-2 right-3" />
        </div>
      )}

      <div className="min-h-0 flex-1 overflow-auto p-4">
        <div
          className={cn(
            'grid gap-4',
            layout === 'grid'
              ? '[grid-template-columns:repeat(auto-fit,minmax(min(100%,400px),1fr))] auto-rows-[minmax(460px,calc(100dvh-7.5rem))]'
              : 'auto-rows-[540px] grid-cols-1',
          )}
        >
          {task.runs.map((run, i) => (
            <RunPanel
              key={run.id}
              run={run}
              entries={outputs[run.id]}
              agents={agents}
              config={config}
              isolated={task.isolate}
              style={{ animationDelay: `${Math.min(i, 6) * 50}ms` }}
            />
          ))}
        </div>
      </div>

      <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this task?</AlertDialogTitle>
            <AlertDialogDescription>
              {running > 0 ? `${running} agent${running === 1 ? ' is' : 's are'} still running and will be stopped. ` : ''}
              Its conversations, worktrees and <span className="font-mono">agent/*</span> branches will be removed. Branches you already merged stay merged.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={onDelete}>Delete</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
