import { cn } from '@/lib/utils';

export type DisplayStatus = 'queued' | 'running' | 'waiting' | 'completed' | 'failed' | 'cancelled' | 'interrupted';

const COLOR: Record<DisplayStatus, string> = {
  queued: 'bg-muted-foreground/50',
  running: 'bg-info',
  waiting: 'bg-warning',
  completed: 'bg-success',
  failed: 'bg-destructive',
  cancelled: 'bg-muted-foreground/60',
  interrupted: 'bg-warning/70',
};

const LABEL: Record<DisplayStatus, string> = {
  queued: 'Queued',
  running: 'Running',
  waiting: 'Needs approval',
  completed: 'Done',
  failed: 'Failed',
  cancelled: 'Stopped',
  interrupted: 'Interrupted',
};

/** A status dot; live states get a soft expanding ring. */
export function StatusDot({ status, className }: { status: DisplayStatus; className?: string }) {
  const live = status === 'running' || status === 'waiting';
  return (
    <span className={cn('relative inline-flex size-2 shrink-0', className)}>
      {live && <span className={cn('absolute inset-0 rounded-full opacity-60 animate-ping', COLOR[status])} />}
      <span className={cn('relative inline-flex size-2 rounded-full transition-colors duration-300', COLOR[status])} />
    </span>
  );
}

export function StatusLabel({ status }: { status: DisplayStatus }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
      <StatusDot status={status} />
      <span key={status} className="animate-rise">{LABEL[status]}</span>
    </span>
  );
}

export function displayStatus(run: { status: string; pendingApproval: unknown }): DisplayStatus {
  return run.pendingApproval ? 'waiting' : (run.status as DisplayStatus);
}
