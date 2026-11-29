import { useEffect, useState, type FormEvent } from 'react';
import {
  ArrowUpIcon,
  BotIcon,
  ChevronDownIcon,
  EyeIcon,
  FolderIcon,
  GitBranchIcon,
  HandIcon,
  Loader2Icon,
  TriangleAlertIcon,
  ZapIcon,
  type LucideIcon,
} from 'lucide-react';
import { toast } from 'sonner';
import type { AgentInfo, CreateTaskRequest, Mode } from '@aggregator/contracts';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Kbd } from '@/components/ui/kbd';
import { Tip } from '@/components/ui/tooltip';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { loadPref, savePref } from '@/lib/format';
import { cn } from '@/lib/utils';

const MODES: { id: Mode; label: string; hint: string; icon: LucideIcon }[] = [
  { id: 'plan', label: 'Read-only', hint: 'Read and plan, never change files', icon: EyeIcon },
  { id: 'ask', label: 'Ask me', hint: 'Pause for your approval on risky steps', icon: HandIcon },
  { id: 'edit', label: 'Auto-edit', hint: 'Change files without asking', icon: ZapIcon },
];

const SUGGESTIONS = ['Add input validation and tests to the signup form', 'Find and fix the slowest database query', 'Write a README for this repository'];

interface Props {
  agents: AgentInfo[];
  defaultCwd: string;
  onLaunch: (body: CreateTaskRequest) => Promise<void>;
}

export default function Composer({ agents, defaultCwd, onLaunch }: Props) {
  const [prompt, setPrompt] = useState('');
  const [cwd, setCwd] = useState(() => loadPref('aa.cwd', ''));
  const [picked, setPicked] = useState(() => new Set(loadPref<string[]>('aa.agents', [])));
  const [mode, setMode] = useState<Mode>(() => loadPref<Mode>('aa.mode', 'plan'));
  const [isolate, setIsolate] = useState(() => loadPref('aa.isolate', true));
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!cwd && defaultCwd) setCwd(defaultCwd);
  }, [defaultCwd, cwd]);

  // Default selection: installed real agents, or the mocks when nothing is installed.
  useEffect(() => {
    if (picked.size || !agents.length) return;
    const real = agents.filter((a) => a.available && a.vendor !== 'Built-in').map((a) => a.id);
    setPicked(new Set(real.length ? real : ['mock', 'mock-acp']));
  }, [agents, picked.size]);

  const toggle = (id: string) =>
    setPicked((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  const selected = agents.filter((a) => picked.has(a.id) && a.available);
  const canLaunch = Boolean(prompt.trim() && cwd.trim() && selected.length && !busy);
  const modeInfo = MODES.find((m) => m.id === mode) ?? MODES[0]!;

  const warnings: string[] = [];
  const noApprovals = mode === 'ask' ? selected.filter((a) => !a.capabilities.approvals) : [];
  if (noApprovals.length) {
    warnings.push(`${noApprovals.map((a) => a.name).join(', ')} can't pause for approval and will run read-only.`);
  }
  if (mode !== 'plan' && !isolate && selected.length > 1) warnings.push('Several agents will edit the same folder at once. Turn on worktree isolation to avoid conflicts.');

  const submit = async (e?: FormEvent) => {
    e?.preventDefault();
    if (!canLaunch) return;
    setBusy(true);
    const body: CreateTaskRequest = { prompt, cwd: cwd.trim(), agentIds: selected.map((a) => a.id), mode, isolate };
    savePref('aa.cwd', body.cwd);
    savePref('aa.agents', body.agentIds);
    savePref('aa.mode', mode);
    savePref('aa.isolate', isolate);
    try {
      await onLaunch(body);
    } catch (err) {
      toast.error((err as Error).message);
      setBusy(false);
    }
  };

  const agentLabel = selected.length === 0 ? 'Choose agents' : selected.length <= 2 ? selected.map((a) => a.name).join(', ') : `${selected.length} agents`;
  const groups = [
    { title: 'ACP · approvals & live sessions', list: agents.filter((a) => a.protocol === 'acp') },
    { title: 'CLI · one process per message', list: agents.filter((a) => a.protocol === 'cli') },
  ];

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto flex min-h-full max-w-2xl flex-col justify-center px-4 py-16">
        <h1 className="animate-rise text-2xl font-semibold tracking-tight">What should your agents work on?</h1>
        <p className="animate-rise text-muted-foreground mt-1.5 text-sm [animation-delay:60ms]">
          One prompt, several agents, side by side. Keep chatting with each, then ship the best result.
        </p>

        <form
          onSubmit={submit}
          className="animate-rise bg-card focus-within:ring-ring/15 focus-within:border-ring/60 mt-6 rounded-xl border shadow-xs transition-[box-shadow,border-color] duration-200 [animation-delay:120ms] focus-within:shadow-md focus-within:ring-4"
        >
          <Textarea
            autoFocus
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) void submit();
            }}
            placeholder="Describe the task…"
            className="max-h-[40vh] min-h-28 resize-none border-0 bg-transparent px-4 pt-4 text-[15px] shadow-none focus-visible:ring-0 dark:bg-transparent"
          />
          <div className="flex items-end gap-2 p-2">
            <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="sm" className={cn('max-w-56', selected.length === 0 && 'text-warning')}>
                  <BotIcon />
                  <span className="truncate">{agentLabel}</span>
                  <ChevronDownIcon className="text-muted-foreground size-3.5" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="w-72">
                {groups.map((g, i) => (
                  <div key={g.title}>
                    {i > 0 && <DropdownMenuSeparator />}
                    <DropdownMenuLabel>{g.title}</DropdownMenuLabel>
                    {g.list.map((a) => (
                      <DropdownMenuCheckboxItem
                        key={a.id}
                        disabled={!a.available}
                        checked={picked.has(a.id) && a.available}
                        onCheckedChange={() => toggle(a.id)}
                        onSelect={(e) => e.preventDefault()}
                      >
                        <span className="truncate">{a.name}</span>
                        <span className="text-muted-foreground ml-auto text-[11px]">{a.available ? a.vendor : 'not installed'}</span>
                      </DropdownMenuCheckboxItem>
                    ))}
                  </div>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="sm">
                  <modeInfo.icon key={mode} className="animate-pop" />
                  {modeInfo.label}
                  <ChevronDownIcon className="text-muted-foreground size-3.5" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="w-64">
                <DropdownMenuLabel>Permissions</DropdownMenuLabel>
                <DropdownMenuRadioGroup value={mode} onValueChange={(v) => setMode(v as Mode)}>
                  {MODES.map((m) => (
                    <DropdownMenuRadioItem key={m.id} value={m.id} className="items-start">
                      <m.icon className="mt-0.5" />
                      <div>
                        <div>{m.label}</div>
                        <div className="text-muted-foreground text-xs">{m.hint}</div>
                      </div>
                    </DropdownMenuRadioItem>
                  ))}
                </DropdownMenuRadioGroup>
              </DropdownMenuContent>
            </DropdownMenu>

            <Tip content={isolate ? 'Each agent works on its own git branch (worktree)' : 'Agents share the folder directly'}>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                aria-pressed={isolate}
                onClick={() => setIsolate((v) => !v)}
                className={cn(isolate ? 'text-foreground' : 'text-muted-foreground')}
              >
                <GitBranchIcon className={cn('transition-transform duration-300', isolate && 'rotate-[360deg]')} />
                {isolate ? 'Worktrees' : 'Shared folder'}
              </Button>
            </Tip>
            </div>

            <div className="flex shrink-0 items-center gap-2">
              <span className="text-muted-foreground hidden items-center gap-1 text-xs sm:flex">
                <Kbd>Ctrl</Kbd>
                <Kbd>↵</Kbd>
              </span>
              <Tip content={`Launch ${selected.length} agent${selected.length === 1 ? '' : 's'}`}>
                <Button type="submit" size="icon-sm" disabled={!canLaunch} className="group rounded-full">
                  {busy ? <Loader2Icon className="animate-spin" /> : <ArrowUpIcon className="transition-transform duration-200 group-hover:-translate-y-0.5" />}
                  <span className="sr-only">Launch</span>
                </Button>
              </Tip>
            </div>
          </div>
        </form>

        <label className="animate-rise group text-muted-foreground mt-3 flex items-center gap-2 px-1 [animation-delay:180ms]">
          <FolderIcon className="size-3.5 shrink-0" />
          <input
            value={cwd}
            onChange={(e) => setCwd(e.target.value)}
            placeholder="C:\path\to\your\repo"
            spellCheck={false}
            className="hover:border-border focus:border-ring focus:text-foreground w-full truncate rounded-sm border-b border-transparent bg-transparent py-0.5 font-mono text-xs transition-colors outline-none"
          />
        </label>

        {warnings.map((w) => (
          <p key={w} className="animate-rise text-warning mt-2 flex items-start gap-2 px-1 text-xs">
            <TriangleAlertIcon className="mt-px size-3.5 shrink-0" />
            {w}
          </p>
        ))}

        {!prompt && (
          <div className="animate-rise mt-8 flex flex-wrap gap-2 [animation-delay:240ms]">
            {SUGGESTIONS.map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setPrompt(s)}
                className="text-muted-foreground hover:text-foreground hover:bg-accent rounded-full border px-3 py-1 text-xs transition-all duration-150 hover:-translate-y-px active:translate-y-0"
              >
                {s}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
