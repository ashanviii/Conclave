import { useState, type CSSProperties } from 'react';
import {
  ArrowRightLeftIcon,
  ArrowUpIcon,
  ChevronDownIcon,
  ExternalLinkIcon,
  GitBranchIcon,
  GitCommitHorizontalIcon,
  GitMergeIcon,
  GitPullRequestIcon,
  Loader2Icon,
  RotateCcwIcon,
  ShieldAlertIcon,
  SquareIcon,
} from 'lucide-react';
import { toast } from 'sonner';
import type { AgentInfo, GitActionResult, OutputEntry, PendingApproval, RunSummary, ServerConfig } from '@aggregator/contracts';
import { api } from '@/api';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Tip } from '@/components/ui/tooltip';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { StatusLabel, displayStatus } from '@/components/status';
import { ACTIVE, formatDuration, useTick } from '@/lib/format';
import { cn } from '@/lib/utils';
import OutputLog from './OutputLog.tsx';
import DiffView from './DiffView.tsx';

const fail = (e: unknown) => toast.error((e as Error).message);

interface Props {
  run: RunSummary;
  entries: OutputEntry[] | undefined;
  agents: AgentInfo[];
  config: ServerConfig;
  isolated: boolean;
  style?: CSSProperties;
}

export default function RunPanel({ run, entries, agents, config, isolated, style }: Props) {
  const active = ACTIVE.has(run.status);
  const status = displayStatus(run);
  useTick(active);
  const elapsed = run.startedAt ? (run.endedAt ?? Date.now()) - run.startedAt : null;

  return (
    <article
      style={style}
      data-status={status}
      className={cn(
        'animate-rise bg-card flex min-h-0 flex-col overflow-hidden rounded-xl border transition-[border-color,box-shadow] duration-300 hover:shadow-sm',
        status === 'waiting' && 'border-warning/60',
        status === 'running' && 'border-info/30',
        status === 'failed' && 'border-destructive/30',
      )}
    >
      <header className="flex items-center gap-3 px-4 pt-3 pb-2">
        <div className="min-w-0">
          <div className="truncate text-sm font-medium">{run.agentName}</div>
          <div className="flex items-center gap-2.5">
            <StatusLabel status={status} />
            <span className="text-muted-foreground text-xs tabular-nums">{formatDuration(elapsed)}</span>
            {run.turns.length > 1 && <span className="text-muted-foreground text-xs">{run.turns.length} msgs</span>}
            {run.meta.costUsd != null && <span className="text-muted-foreground text-xs tabular-nums">${run.meta.costUsd.toFixed(3)}</span>}
          </div>
        </div>
        <div className="ml-auto flex items-center gap-0.5">
          {active ? (
            <Tip content="Stop">
              <Button variant="ghost" size="icon-sm" onClick={() => api.cancelRun(run.id).catch(fail)}>
                <SquareIcon className="fill-current size-3" />
              </Button>
            </Tip>
          ) : (
            <div className="animate-in fade-in flex items-center gap-0.5 duration-200">
              <Tip content="Run again from scratch">
                <Button variant="ghost" size="icon-sm" className="group" onClick={() => api.rerun(run.id).catch(fail)}>
                  <RotateCcwIcon className="transition-transform duration-500 group-hover:-rotate-180" />
                </Button>
              </Tip>
              <HandoffDialog run={run} agents={agents} />
              <ShipMenu run={run} isolated={isolated} ghAvailable={config.ghAvailable} />
            </div>
          )}
        </div>
      </header>

      {(run.branch || run.handoffFrom || run.git.mergedInto || run.git.prUrl) && (
        <div className="text-muted-foreground flex flex-wrap items-center gap-2 px-4 pb-2 text-xs">
          {run.branch && (
            <Tip content={run.worktree}>
              <span className="inline-flex items-center gap-1 font-mono">
                <GitBranchIcon className="size-3" />
                {run.branch}
              </span>
            </Tip>
          )}
          {run.handoffFrom && (
            <span className="inline-flex items-center gap-1">
              <ArrowRightLeftIcon className="size-3" />
              from {run.handoffFrom.agentName}
            </span>
          )}
          {run.git.commits.length > 0 && <Badge variant="secondary" className="animate-pop">{run.git.commits.length} commit{run.git.commits.length === 1 ? '' : 's'}</Badge>}
          {run.git.mergedInto && <Badge variant="success" className="animate-pop"><GitMergeIcon />{run.git.mergedInto}</Badge>}
          {run.git.prUrl && (
            <Badge variant="success" asChild className="animate-pop">
              <a href={run.git.prUrl} target="_blank" rel="noreferrer"><GitPullRequestIcon />PR<ExternalLinkIcon /></a>
            </Badge>
          )}
        </div>
      )}

      <Tabs defaultValue="output" className="min-h-0 flex-1 gap-0">
        <TabsList className="h-9 w-full justify-start rounded-none border-b bg-transparent p-0 px-3 dark:bg-transparent">
          {(['output', 'diff'] as const).map((v) => (
            <TabsTrigger
              key={v}
              value={v}
              className="text-muted-foreground data-[state=active]:text-foreground data-[state=active]:after:bg-foreground relative h-full flex-none rounded-none border-0 bg-transparent px-2 shadow-none after:absolute after:inset-x-2 after:bottom-0 after:h-0.5 after:scale-x-0 after:rounded-full after:transition-transform after:duration-200 data-[state=active]:bg-transparent data-[state=active]:shadow-none data-[state=active]:after:scale-x-100 dark:data-[state=active]:bg-transparent dark:data-[state=active]:border-0"
            >
              {v === 'output' ? 'Conversation' : 'Changes'}
            </TabsTrigger>
          ))}
        </TabsList>
        <TabsContent value="output" className="relative min-h-0">
          <OutputLog entries={entries} turns={run.turns} active={active} />
        </TabsContent>
        <TabsContent value="diff" className="min-h-0">
          <DiffView runId={run.id} version={`${run.status}:${run.turns.length}:${run.git.commits.length}`} />
        </TabsContent>
      </Tabs>

      {run.pendingApproval && <ApprovalCard key={run.pendingApproval.id} runId={run.id} approval={run.pendingApproval} />}
      <FollowUpBox run={run} />
    </article>
  );
}

function ApprovalCard({ runId, approval }: { runId: string; approval: PendingApproval }) {
  const [busy, setBusy] = useState<string | null>(null);
  const respond = (optionId: string | null) => {
    setBusy(optionId ?? 'decline');
    api.respondApproval(runId, { approvalId: approval.id, optionId }).catch((e) => {
      fail(e);
      setBusy(null);
    });
  };
  const hasReject = approval.options.some((o) => o.kind.startsWith('reject'));
  return (
    <div className="animate-in fade-in slide-in-from-bottom-2 mx-3 mb-2 duration-300">
      <div className="animate-attention border-warning/50 bg-warning/5 rounded-lg border p-3">
        <div className="flex items-start gap-2.5">
          <ShieldAlertIcon className="text-warning mt-0.5 size-4 shrink-0" />
          <div className="min-w-0 flex-1">
            <div className="text-sm font-medium">{approval.title}</div>
            {approval.detail && <pre className="text-muted-foreground mt-1 max-h-24 overflow-auto font-mono text-[11px] break-all whitespace-pre-wrap">{approval.detail}</pre>}
          </div>
        </div>
        <div className="mt-3 flex flex-wrap justify-end gap-2">
          {/* Every approval can be declined, even if the agent offered no reject option. */}
          {!hasReject && (
            <Button size="xs" variant="outline" disabled={!!busy} onClick={() => respond(null)}>Decline</Button>
          )}
          {[...approval.options]
            .sort((a, b) => Number(a.kind.startsWith('allow')) - Number(b.kind.startsWith('allow')))
            .map((o) => (
              <Button key={o.optionId} size="xs" variant={o.kind.startsWith('allow') ? 'default' : 'outline'} disabled={!!busy} onClick={() => respond(o.optionId)}>
                {busy === o.optionId && <Loader2Icon className="animate-spin" />}
                {o.name}
              </Button>
            ))}
        </div>
      </div>
    </div>
  );
}

function FollowUpBox({ run }: { run: RunSummary }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const active = ACTIVE.has(run.status);
  const canSend = Boolean(text.trim()) && !active && !busy;
  const send = async () => {
    if (!canSend) return;
    setBusy(true);
    try {
      await api.sendMessage(run.id, text);
      setText('');
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="p-2.5 pt-1">
      <div className="bg-background focus-within:border-ring/60 focus-within:ring-ring/15 flex items-end gap-2 rounded-lg border py-1.5 pr-1.5 pl-3 transition-[border-color,box-shadow] duration-200 focus-within:ring-[3px] dark:bg-input/20">
        <textarea
          rows={1}
          value={text}
          disabled={busy}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              void send();
            }
          }}
          placeholder={active ? 'Working… type your next message' : `Reply to ${run.agentName}`}
          className="placeholder:text-muted-foreground field-sizing-content max-h-32 min-h-6 flex-1 resize-none bg-transparent py-1 text-sm outline-none"
        />
        <Button size="icon-xs" className="group rounded-full" disabled={!canSend} onClick={() => void send()} aria-label="Send">
          {busy ? <Loader2Icon className="animate-spin" /> : <ArrowUpIcon className="transition-transform duration-200 group-hover:-translate-y-0.5" />}
        </Button>
      </div>
    </div>
  );
}

function HandoffDialog({ run, agents }: { run: RunSummary; agents: AgentInfo[] }) {
  const candidates = agents.filter((a) => a.available);
  const [open, setOpen] = useState(false);
  const [agentId, setAgentId] = useState(() => candidates.find((a) => a.id !== run.agentId)?.id ?? candidates[0]?.id ?? '');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const start = () => {
    setBusy(true);
    api.handoff(run.id, { agentId, note })
      .then(() => {
        setOpen(false);
        setNote('');
        toast.success(`Handed off to ${candidates.find((a) => a.id === agentId)?.name ?? agentId}`);
      })
      .catch(fail)
      .finally(() => setBusy(false));
  };
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <Tip content="Hand off to another agent">
        <Button variant="ghost" size="icon-sm" className="group" onClick={() => setOpen(true)}>
          <ArrowRightLeftIcon className="transition-transform duration-300 group-hover:translate-x-0.5" />
        </Button>
      </Tip>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Hand off</DialogTitle>
          <DialogDescription>The next agent starts from {run.agentName}'s changes and final report.</DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-2 gap-2">
          {candidates.map((a) => (
            <button
              key={a.id}
              type="button"
              onClick={() => setAgentId(a.id)}
              className={cn(
                'rounded-lg border px-3 py-2 text-left text-sm transition-all duration-150 active:scale-[0.98]',
                agentId === a.id ? 'border-foreground ring-foreground/10 bg-accent ring-[3px]' : 'hover:bg-accent/60',
              )}
            >
              <div className="truncate font-medium">{a.name}</div>
              <div className="text-muted-foreground text-xs">{a.protocol === 'acp' ? 'Approvals · live session' : 'CLI'}</div>
            </button>
          ))}
        </div>
        <div className="grid gap-2">
          <Label htmlFor={`note-${run.id}`}>Instructions <span className="text-muted-foreground font-normal">(optional)</span></Label>
          <Textarea id={`note-${run.id}`} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Review this and add tests" className="min-h-20" />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
          <Button disabled={!agentId || busy} onClick={start}>
            {busy && <Loader2Icon className="animate-spin" />}
            Start handoff
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

type ShipAction = 'commit' | 'merge' | 'pr' | null;

function ShipMenu({ run, isolated, ghAvailable }: { run: RunSummary; isolated: boolean; ghAvailable: boolean }) {
  const [dialog, setDialog] = useState<ShipAction>(null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const canShip = isolated && Boolean(run.worktree);

  const go = (fn: () => Promise<GitActionResult>) => {
    setBusy(true);
    fn()
      .then((r) => {
        setDialog(null);
        setMessage('');
        const url = r.url;
        toast.success(r.message, url ? { action: { label: 'Open', onClick: () => window.open(url, '_blank', 'noreferrer') } } : undefined);
      })
      .catch(fail)
      .finally(() => setBusy(false));
  };

  const trigger = (
    <Button variant="outline" size="xs" disabled={!canShip} className="ml-1">
      Ship
      <ChevronDownIcon className="text-muted-foreground" />
    </Button>
  );

  if (!canShip) {
    return (
      <Tip content="Shipping needs worktree isolation (turn it on when creating the task)">
        <span tabIndex={0}>{trigger}</span>
      </Tip>
    );
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>{trigger}</DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-60">
          <DropdownMenuLabel className="font-mono">{run.branch}</DropdownMenuLabel>
          <DropdownMenuItem onSelect={() => setDialog('commit')}>
            <GitCommitHorizontalIcon />
            Commit…
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => setDialog('merge')}>
            <GitMergeIcon />
            Merge into my checkout…
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem disabled={!ghAvailable} onSelect={() => setDialog('pr')}>
            <GitPullRequestIcon />
            {ghAvailable ? 'Push & open pull request…' : 'Pull request (needs gh)'}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <Dialog open={dialog === 'commit'} onOpenChange={(o) => !o && setDialog(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Commit changes</DialogTitle>
            <DialogDescription>Commits everything in this agent's worktree to <span className="font-mono">{run.branch}</span>.</DialogDescription>
          </DialogHeader>
          <Input
            autoFocus
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && go(() => api.commit(run.id, message))}
            placeholder={`${run.agentName}: …`}
          />
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialog(null)}>Cancel</Button>
            <Button disabled={busy} onClick={() => go(() => api.commit(run.id, message))}>
              {busy && <Loader2Icon className="animate-spin" />}
              Commit
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={dialog === 'merge' || dialog === 'pr'} onOpenChange={(o) => !o && setDialog(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{dialog === 'pr' ? 'Open a pull request?' : 'Merge into your checkout?'}</AlertDialogTitle>
            <AlertDialogDescription>
              {dialog === 'pr'
                ? `Pending changes are committed, ${run.branch} is pushed to origin, and a GitHub pull request is opened with the agent's summary.`
                : `Pending changes are committed, then ${run.branch} is merged into the branch checked out in your repository. If there's a conflict, the merge is cancelled and nothing changes.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={busy}
              onClick={(e) => {
                e.preventDefault(); // keep open until the request finishes
                go(() => (dialog === 'pr' ? api.createPr(run.id) : api.merge(run.id)));
              }}
            >
              {busy && <Loader2Icon className="animate-spin" />}
              {dialog === 'pr' ? 'Push & open PR' : 'Merge'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
