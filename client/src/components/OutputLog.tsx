import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownIcon,
  ChevronRightIcon,
  CircleAlertIcon,
  CircleCheckIcon,
  CircleDotIcon,
  CircleIcon,
  ShieldCheckIcon,
  SparklesIcon,
  WrenchIcon,
} from 'lucide-react';
import type { OutputEntry, Turn } from '@aggregator/contracts';
import { Button } from '@/components/ui/button';
import { CopyButton } from '@/components/copy-button';
import { cn } from '@/lib/utils';

const SOURCE_LABEL = { initial: 'Task', 'follow-up': 'You', handoff: 'Handoff' } as const;

/** Join streamed chunks and consecutive plain-text lines into readable blocks. */
function mergeBlocks(entries: OutputEntry[]): OutputEntry[] {
  const out: OutputEntry[] = [];
  for (const e of entries) {
    const prev = out.at(-1);
    const joinable = prev && prev.kind === e.kind && prev.turn === e.turn && (e.append || e.kind === 'text' || e.kind === 'stderr');
    if (prev && joinable) out[out.length - 1] = { ...prev, text: prev.text + (e.append ? '' : '\n') + e.text };
    else out.push(e);
  }
  return out;
}

export default function OutputLog({ entries, turns, active }: { entries: OutputEntry[] | undefined; turns: Turn[]; active: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const [showJump, setShowJump] = useState(false);
  const blocks = useMemo(() => mergeBlocks(entries ?? []), [entries]);
  // Only animate blocks that arrive after the log first renders.
  const initialCount = useRef<number | null>(null);
  if (initialCount.current === null && entries) initialCount.current = blocks.length;

  const onScroll = () => {
    const el = ref.current;
    if (!el) return;
    stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 48;
    if (stick.current) setShowJump(false);
  };
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (stick.current) el.scrollTop = el.scrollHeight;
    else setShowJump(true);
  }, [blocks, active]);
  useEffect(() => {
    if (ref.current) ref.current.scrollTop = ref.current.scrollHeight;
  }, []);

  if (!entries) {
    return (
      <div className="space-y-3 p-4">
        {[70, 90, 55].map((w) => (
          <div key={w} className="bg-muted h-3 animate-pulse rounded" style={{ width: `${w}%` }} />
        ))}
      </div>
    );
  }

  return (
    <>
      <div ref={ref} onScroll={onScroll} className="h-full space-y-3 overflow-y-auto px-4 py-3">
        {blocks.length === 0 && !active && <p className="text-muted-foreground py-6 text-center text-xs">No output.</p>}
        {blocks.map((e, i) => (
          <Block key={`${i}-${e.ts}`} entry={e} turns={turns} animate={i >= (initialCount.current ?? 0)} />
        ))}
        {active && <TypingDots />}
      </div>
      {showJump && (
        <Button
          size="xs"
          variant="secondary"
          className="animate-in fade-in slide-in-from-bottom-2 absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full shadow-md"
          onClick={() => {
            ref.current?.scrollTo({ top: ref.current.scrollHeight, behavior: 'smooth' });
            stick.current = true;
            setShowJump(false);
          }}
        >
          <ArrowDownIcon />
          New output
        </Button>
      )}
    </>
  );
}

function TypingDots() {
  return (
    <div className="flex h-5 items-center gap-1 pl-0.5" aria-label="Agent is working">
      {[0, 150, 300].map((d) => (
        <span key={d} className="bg-muted-foreground animate-typing size-1.5 rounded-full" style={{ animationDelay: `${d}ms` }} />
      ))}
    </div>
  );
}

function Block({ entry: e, turns, animate }: { entry: OutputEntry; turns: Turn[]; animate: boolean }) {
  const a = animate ? 'animate-rise' : '';
  switch (e.kind) {
    case 'user':
      return <UserMessage entry={e} label={SOURCE_LABEL[turns[e.turn]?.source ?? 'follow-up']} className={a} />;
    case 'text':
      return <p className={cn('text-sm leading-relaxed break-words whitespace-pre-wrap', a)}>{e.text}</p>;
    case 'thought':
      return (
        <p className={cn('text-muted-foreground flex gap-2 text-xs leading-relaxed italic', a)}>
          <SparklesIcon className="mt-0.5 size-3 shrink-0" />
          <span className="whitespace-pre-wrap">{e.text}</span>
        </p>
      );
    case 'tool':
      return (
        <div className={cn('bg-muted/60 text-muted-foreground flex w-fit max-w-full items-center gap-2 rounded-md px-2 py-1 font-mono text-xs', a)} title={e.text}>
          <WrenchIcon className="size-3 shrink-0" />
          <span className="truncate">{e.text}</span>
        </div>
      );
    case 'tool_result':
      return <Collapsible text={e.text} error={e.isError} className={a} />;
    case 'plan':
      return (
        <ul className={cn('space-y-1 rounded-md border px-3 py-2 text-xs', a)}>
          {e.text.split('\n').map((line, i) => {
            const done = line.startsWith('[x]');
            const doing = line.startsWith('[~]');
            const Icon = done ? CircleCheckIcon : doing ? CircleDotIcon : CircleIcon;
            return (
              <li key={i} className={cn('flex items-center gap-2', done ? 'text-muted-foreground line-through' : doing ? 'text-foreground' : 'text-muted-foreground')}>
                <Icon className={cn('size-3.5 shrink-0', done && 'text-success', doing && 'text-info')} />
                {line.replace(/^\[.\]\s*/, '')}
              </li>
            );
          })}
        </ul>
      );
    case 'approval':
      return (
        <p className={cn('text-warning flex items-center gap-2 text-xs', a)}>
          <ShieldCheckIcon className="size-3.5 shrink-0" />
          {e.text}
        </p>
      );
    case 'info':
      return <p className={cn('text-muted-foreground font-mono text-[11px] break-all', a)}>{e.text}</p>;
    case 'stderr':
      return <pre className={cn('text-warning/90 font-mono text-[11px] break-all whitespace-pre-wrap', a)}>{e.text}</pre>;
    case 'error':
      return (
        <div className={cn('border-destructive/30 bg-destructive/5 text-destructive flex gap-2 rounded-md border px-2.5 py-2 text-xs', a)}>
          <CircleAlertIcon className="mt-px size-3.5 shrink-0" />
          <span className="break-words whitespace-pre-wrap">{e.text}</span>
        </div>
      );
    case 'result':
      return (
        <div className={cn('group border-success/60 relative border-l-2 pl-3 text-sm leading-relaxed', a)}>
          <div className="text-success mb-0.5 text-[11px] font-medium">Final</div>
          <p className="break-words whitespace-pre-wrap">{e.text}</p>
          <CopyButton text={e.text} className="absolute top-0 right-0 opacity-0 transition-opacity group-hover:opacity-100" />
        </div>
      );
  }
}

function UserMessage({ entry, label, className }: { entry: OutputEntry; label: string; className?: string }) {
  const long = entry.text.length > 320 || entry.text.split('\n').length > 6;
  const [open, setOpen] = useState(false);
  return (
    <div className={cn('group flex flex-col items-end gap-1 pt-1', className)}>
      <div className="text-muted-foreground flex items-center gap-1 text-[11px]">
        <CopyButton text={entry.text} className="opacity-0 transition-opacity group-hover:opacity-100" />
        {label}
      </div>
      <div className="bg-muted max-w-[90%] rounded-2xl rounded-tr-md px-3.5 py-2 text-sm">
        <p className={cn('break-words whitespace-pre-wrap', long && !open && 'line-clamp-5')}>{entry.text}</p>
        {long && (
          <button className="text-muted-foreground hover:text-foreground mt-1 text-xs transition-colors" onClick={() => setOpen((o) => !o)}>
            {open ? 'Show less' : 'Show more'}
          </button>
        )}
      </div>
    </div>
  );
}

function Collapsible({ text, error, className }: { text: string; error?: boolean; className?: string }) {
  const [open, setOpen] = useState(false);
  const first = text.split('\n')[0] ?? '';
  const multi = text.includes('\n') || text.length > 90;
  return (
    <div className={cn('font-mono text-xs', error ? 'text-destructive' : 'text-muted-foreground', className)}>
      <button
        disabled={!multi}
        onClick={() => setOpen((o) => !o)}
        className="hover:text-foreground flex max-w-full items-center gap-1.5 transition-colors disabled:hover:text-inherit"
      >
        <ChevronRightIcon className={cn('size-3 shrink-0 transition-transform duration-200', open && 'rotate-90', !multi && 'opacity-0')} />
        <span className="truncate">{first || '(empty)'}</span>
      </button>
      <div className={cn('grid transition-[grid-template-rows] duration-200 ease-out', open ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]')}>
        <pre className="ml-4.5 overflow-hidden break-all whitespace-pre-wrap">
          <span className="mt-1 block max-h-64 overflow-auto border-l pl-2.5">{text}</span>
        </pre>
      </div>
    </div>
  );
}
