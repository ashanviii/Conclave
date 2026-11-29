// A looping, simulated preview of the app: three agents working on one prompt.
import { useEffect, useState } from 'react';
import { ShieldAlertIcon, WrenchIcon } from 'lucide-react';
import { StatusDot, type DisplayStatus } from '@/components/status';
import { cn } from '@/lib/utils';

type Line = { k: 'text' | 'tool' | 'result' | 'approval'; t: string };

const AGENTS: { name: string; branch: string; lines: Line[] }[] = [
  {
    name: 'Claude Code',
    branch: 'agent/claude-3f9a',
    lines: [
      { k: 'text', t: "I'll add a token bucket in front of /login." },
      { k: 'tool', t: 'Read src/routes/auth.ts' },
      { k: 'tool', t: 'Edit src/middleware/rateLimit.ts' },
      { k: 'tool', t: 'Bash: npm test' },
      { k: 'result', t: 'Rate limiting added. 14 tests pass.' },
    ],
  },
  {
    name: 'Gemini CLI',
    branch: 'agent/gemini-81c2',
    lines: [
      { k: 'text', t: 'Plan: use express-rate-limit with a Redis store.' },
      { k: 'approval', t: 'Run npm install express-rate-limit?' },
      { k: 'tool', t: 'Edit src/app.ts' },
      { k: 'result', t: 'Done. Limit is 5 attempts per minute.' },
    ],
  },
  {
    name: 'Codex',
    branch: 'agent/codex-c40e',
    lines: [
      { k: 'tool', t: 'Search "login" in src/' },
      { k: 'text', t: 'Adding a per-IP sliding window.' },
      { k: 'tool', t: 'Edit src/routes/auth.ts' },
      { k: 'tool', t: 'Edit test/auth.test.ts' },
      { k: 'result', t: 'Implemented, with 3 new tests.' },
    ],
  },
];

const SPEED = [1, 0.8, 0.9]; // steps per tick, so agents finish at different times
const TICK = 650;
const APPROVAL_HOLD = 4; // ticks the approval card stays up

function reducedMotion() {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export default function HeroDemo() {
  const [tick, setTick] = useState(() => (reducedMotion() ? 1000 : 0));
  useEffect(() => {
    if (reducedMotion()) return;
    const id = setInterval(() => setTick((t) => (t > 26 ? 0 : t + 1)), TICK);
    return () => clearInterval(id);
  }, []);

  return (
    <div className="bg-card overflow-hidden rounded-xl border shadow-2xl shadow-black/5 dark:shadow-black/40">
      <div className="flex h-10 items-center gap-2 border-b px-4">
        <span className="flex gap-1.5">
          {[0, 1, 2].map((i) => <span key={i} className="bg-muted-foreground/25 size-2.5 rounded-full" />)}
        </span>
        <span className="text-muted-foreground mx-auto truncate pr-10 text-xs">Add rate limiting to the /login endpoint</span>
      </div>
      <div className="grid gap-3 p-3 sm:grid-cols-3">
        {AGENTS.map((agent, i) => (
          <AgentColumn key={agent.name} agent={agent} tick={tick} speed={SPEED[i] ?? 1} className={i === 2 ? 'hidden sm:flex' : undefined} />
        ))}
      </div>
    </div>
  );
}

function AgentColumn({ agent, tick, speed, className }: { agent: (typeof AGENTS)[number]; tick: number; speed: number; className?: string }) {
  // Work out how many lines are visible, pausing on approval lines.
  let budget = Math.max(0, tick - 1) * speed;
  let shown = 0;
  let waiting = false;
  for (const line of agent.lines) {
    if (budget < 1) break;
    if (line.k === 'approval') {
      if (budget < 1 + APPROVAL_HOLD) {
        waiting = true;
        break;
      }
      budget -= APPROVAL_HOLD;
    }
    budget -= 1;
    shown += 1;
  }
  const done = shown >= agent.lines.length;
  const status: DisplayStatus = tick === 0 ? 'queued' : waiting ? 'waiting' : done ? 'completed' : 'running';
  const approval = agent.lines.find((l) => l.k === 'approval');

  return (
    <div
      className={cn(
        'bg-background flex h-60 flex-col rounded-lg border p-3 text-left transition-colors duration-500',
        status === 'waiting' && 'border-warning/60',
        className,
      )}
    >
      <div className="flex items-center justify-between">
        <span className="text-sm font-medium">{agent.name}</span>
        <StatusDot status={status} />
      </div>
      <span className="text-muted-foreground font-mono text-[10px]">{agent.branch}</span>
      <div className="mt-3 flex-1 space-y-2 overflow-hidden">
        {agent.lines.slice(0, shown).map((l, i) =>
          l.k === 'approval' ? (
            <p key={i} className="animate-rise text-warning flex items-center gap-1.5 text-[11px]">
              <ShieldAlertIcon className="size-3" /> Approved
            </p>
          ) : (
            <Row key={i} line={l} />
          ),
        )}
        {waiting && approval && (
          <div className="animate-rise border-warning/50 bg-warning/5 rounded-md border p-2">
            <p className="text-[11px] font-medium">{approval.t}</p>
            <div className="mt-2 flex justify-end gap-1.5">
              <span className="rounded border px-2 py-0.5 text-[10px]">Reject</span>
              <span className="bg-primary text-primary-foreground animate-pulse rounded px-2 py-0.5 text-[10px]">Allow</span>
            </div>
          </div>
        )}
        {status === 'running' && (
          <div className="flex gap-1 pt-1">
            {[0, 150, 300].map((d) => <span key={d} className="bg-muted-foreground animate-typing size-1 rounded-full" style={{ animationDelay: `${d}ms` }} />)}
          </div>
        )}
      </div>
    </div>
  );
}

function Row({ line }: { line: Line }) {
  if (line.k === 'tool') {
    return (
      <div className="animate-rise bg-muted/70 text-muted-foreground flex w-fit max-w-full items-center gap-1.5 rounded px-1.5 py-0.5 font-mono text-[10px]">
        <WrenchIcon className="size-2.5 shrink-0" />
        <span className="truncate">{line.t}</span>
      </div>
    );
  }
  if (line.k === 'result') {
    return <p className="animate-rise border-success/60 border-l-2 pl-2 text-[11px] leading-snug">{line.t}</p>;
  }
  return <p className="animate-rise text-[11px] leading-snug">{line.t}</p>;
}
