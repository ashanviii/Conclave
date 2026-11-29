import { useState, type ReactElement } from 'react';
import { BotIcon, MoonIcon, PlusIcon, RefreshCwIcon, SunIcon, TerminalIcon } from 'lucide-react';
import type { AgentInfo, TaskWithRuns } from '@aggregator/contracts';
import { Button } from '@/components/ui/button';
import { Link } from '@/lib/router';
import { Kbd } from '@/components/ui/kbd';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Tip } from '@/components/ui/tooltip';
import { StatusDot, displayStatus } from '@/components/status';
import { timeAgo } from '@/lib/format';
import type { useTheme } from '@/lib/theme';
import { cn } from '@/lib/utils';

interface Props {
  tasks: TaskWithRuns[];
  agents: AgentInfo[];
  selected: string | null;
  connected: boolean;
  theme: ReturnType<typeof useTheme>;
  onSelect: (id: string) => void;
  onNew: () => void;
  onRefreshAgents: () => Promise<unknown>;
  className?: string;
}

export default function Sidebar({ tasks, agents, selected, connected, theme, onSelect, onNew, onRefreshAgents, className }: Props) {
  const ready = agents.filter((a) => a.available);
  return (
    <aside className={cn('bg-sidebar hidden w-64 shrink-0 flex-col border-r md:flex', className)}>
      <div className="flex h-14 items-center gap-2.5 px-4">
        <Link href="/" className="group flex items-center gap-2.5" aria-label="Agent Aggregator home">
          <span className="bg-primary text-primary-foreground grid size-7 place-items-center rounded-lg transition-transform duration-200 group-hover:-rotate-6">
            <TerminalIcon className="size-4" />
          </span>
          <span className="text-sm font-semibold tracking-tight">Agent Aggregator</span>
        </Link>
        <Tip content={connected ? 'Connected' : 'Reconnecting…'} side="right">
          <span className="ml-auto inline-flex size-5 items-center justify-center">
            <span className={cn('size-1.5 rounded-full transition-colors duration-500', connected ? 'bg-success' : 'bg-warning animate-pulse')} />
          </span>
        </Tip>
      </div>

      <div className="px-3">
        <Button variant="outline" className="group w-full justify-start" onClick={onNew}>
          <PlusIcon className="transition-transform duration-300 group-hover:rotate-90" />
          New task
          <Kbd className="ml-auto">N</Kbd>
        </Button>
      </div>

      <div className="text-muted-foreground mt-6 mb-1 px-5 text-xs font-medium">Tasks</div>
      <nav className="flex-1 space-y-0.5 overflow-y-auto px-3 pb-3">
        {tasks.length === 0 && <p className="text-muted-foreground px-2 py-3 text-xs">Nothing yet. Your tasks will show up here.</p>}
        {tasks.map((t) => {
          const waiting = t.runs.some((r) => r.pendingApproval);
          const active = selected === t.id;
          return (
            <button
              key={t.id}
              onClick={() => onSelect(t.id)}
              className={cn(
                'animate-rise group relative w-full rounded-md px-2.5 py-2 text-left transition-colors duration-150',
                active ? 'bg-accent text-accent-foreground' : 'hover:bg-accent/60 text-foreground/80 hover:text-foreground',
              )}
            >
              <span
                className={cn(
                  'bg-foreground absolute top-2 bottom-2 left-0 w-0.5 rounded-full transition-all duration-200',
                  active ? 'opacity-100' : 'scale-y-0 opacity-0',
                )}
              />
              <div className="truncate text-sm">{t.title}</div>
              <div className="mt-1 flex items-center gap-2">
                <span className="flex gap-1">
                  {t.runs.map((r) => (
                    <StatusDot key={r.id} status={displayStatus(r)} className="size-1.5 [&>span]:size-1.5" />
                  ))}
                </span>
                <span className={cn('ml-auto text-[11px]', waiting ? 'text-warning' : 'text-muted-foreground')}>
                  {waiting ? 'Needs approval' : timeAgo(t.createdAt)}
                </span>
              </div>
            </button>
          );
        })}
      </nav>

      <div className="flex items-center gap-1 border-t p-3">
        <AgentsPopover agents={agents} onRefresh={onRefreshAgents}>
          <Button variant="ghost" size="sm" className="text-muted-foreground">
            <BotIcon />
            {ready.length} agent{ready.length === 1 ? '' : 's'} ready
          </Button>
        </AgentsPopover>
        <Tip content={theme.resolved === 'dark' ? 'Light mode' : 'Dark mode'}>
          <Button variant="ghost" size="icon-sm" className="text-muted-foreground ml-auto" onClick={theme.toggle}>
            <span className="relative size-4">
              <SunIcon className="absolute inset-0 size-4 rotate-0 scale-100 transition-all duration-300 dark:-rotate-90 dark:scale-0" />
              <MoonIcon className="absolute inset-0 size-4 rotate-90 scale-0 transition-all duration-300 dark:rotate-0 dark:scale-100" />
            </span>
            <span className="sr-only">Toggle theme</span>
          </Button>
        </Tip>
      </div>
    </aside>
  );
}

function AgentsPopover({ agents, onRefresh, children }: { agents: AgentInfo[]; onRefresh: () => Promise<unknown>; children: ReactElement }) {
  const [spinning, setSpinning] = useState(false);
  return (
    <Popover>
      <PopoverTrigger asChild>{children}</PopoverTrigger>
      <PopoverContent side="top" align="start" className="w-72 p-0">
        <div className="flex items-center justify-between px-3 py-2.5">
          <span className="text-sm font-medium">Agents</span>
          <Tip content="Re-detect installed CLIs">
            <Button
              variant="ghost"
              size="icon-xs"
              onClick={() => {
                setSpinning(true);
                void onRefresh().finally(() => setTimeout(() => setSpinning(false), 400));
              }}
            >
              <RefreshCwIcon className={cn('size-3.5', spinning && 'animate-spin')} />
            </Button>
          </Tip>
        </div>
        <ul className="max-h-80 overflow-y-auto border-t p-1">
          {agents.map((a) => (
            <li key={a.id} className="flex items-center gap-2.5 rounded-sm px-2 py-1.5 text-sm">
              <span className={cn('size-1.5 rounded-full', a.available ? 'bg-success' : 'bg-muted-foreground/30')} />
              <span className={cn('truncate', !a.available && 'text-muted-foreground')}>{a.name}</span>
              <span className="text-muted-foreground ml-auto font-mono text-[10px] uppercase">
                {a.available ? a.protocol : 'missing'}
              </span>
            </li>
          ))}
        </ul>
      </PopoverContent>
    </Popover>
  );
}
