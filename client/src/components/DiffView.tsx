import { useCallback, useEffect, useMemo, useState } from 'react';
import { ChevronRightIcon, FileDiffIcon, RefreshCwIcon } from 'lucide-react';
import type { DiffResult } from '@aggregator/contracts';
import { api } from '@/api';
import { Button } from '@/components/ui/button';
import { Tip } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';

interface FileDiff {
  path: string;
  lines: string[];
  adds: number;
  dels: number;
}

function parsePatch(patch: string): FileDiff[] {
  const files: FileDiff[] = [];
  let cur: FileDiff | null = null;
  for (const line of patch.split('\n')) {
    if (line.startsWith('diff --git')) {
      const m = / b\/(.+)$/.exec(line);
      cur = { path: m?.[1] ?? line, lines: [], adds: 0, dels: 0 };
      files.push(cur);
    } else if (cur) {
      if (line.startsWith('+++') || line.startsWith('---') || line.startsWith('index ') || /^(new|deleted) file mode/.test(line)) continue;
      if (line.startsWith('+')) cur.adds++;
      else if (line.startsWith('-')) cur.dels++;
      cur.lines.push(line);
    }
  }
  return files;
}

/** `version` changes whenever the run might have new changes, which triggers a refresh. */
export default function DiffView({ runId, version }: { runId: string; version: string }) {
  const [data, setData] = useState<DiffResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(() => {
    setLoading(true);
    api.diff(runId)
      .then((d) => {
        setData(d);
        setError(null);
      })
      .catch((e: Error) => setError(e.message))
      .finally(() => setLoading(false));
  }, [runId]);

  useEffect(load, [load, version]);

  const files = useMemo(() => (data?.patch ? parsePatch(data.patch) : []), [data]);
  const adds = files.reduce((n, f) => n + f.adds, 0);
  const dels = files.reduce((n, f) => n + f.dels, 0);

  return (
    <div className="flex h-full flex-col">
      <div className="text-muted-foreground flex h-9 shrink-0 items-center gap-3 px-4 text-xs">
        {files.length > 0 ? (
          <span className="tabular-nums">
            {files.length} file{files.length === 1 ? '' : 's'} · <span className="text-success">+{adds}</span> <span className="text-destructive">−{dels}</span>
          </span>
        ) : (
          <span>{loading && !data ? 'Loading…' : ''}</span>
        )}
        {data?.shared && <span className="truncate">Shared folder: may include others' edits</span>}
        <Tip content="Refresh">
          <Button variant="ghost" size="icon-xs" className="ml-auto" onClick={load} disabled={loading}>
            <RefreshCwIcon className={cn('size-3.5', loading && 'animate-spin')} />
          </Button>
        </Tip>
      </div>

      <div className="min-h-0 flex-1 overflow-auto">
        {error && <p className="text-destructive px-4 text-xs">{error}</p>}
        {data && !data.isRepo && <Empty text={data.note ?? 'Not a git repository, so there is nothing to diff.'} />}
        {data?.isRepo && files.length === 0 && <Empty text="No changes yet." />}
        {files.map((f) => (
          <FileBlock key={f.path} file={f} />
        ))}
      </div>
    </div>
  );
}

function Empty({ text }: { text: string }) {
  return (
    <div className="animate-rise text-muted-foreground flex flex-col items-center gap-2 py-12 text-xs">
      <FileDiffIcon className="size-5 opacity-60" />
      {text}
    </div>
  );
}

function FileBlock({ file }: { file: FileDiff }) {
  const [open, setOpen] = useState(true);
  return (
    <div className="animate-rise border-t first:border-t-0">
      <button
        onClick={() => setOpen((o) => !o)}
        className="bg-card/95 hover:bg-accent/50 sticky top-0 z-10 flex w-full items-center gap-2 px-4 py-1.5 text-left font-mono text-xs backdrop-blur transition-colors"
      >
        <ChevronRightIcon className={cn('size-3 shrink-0 transition-transform duration-200', open && 'rotate-90')} />
        <span className="truncate">{file.path}</span>
        <span className="ml-auto shrink-0 tabular-nums">
          <span className="text-success">+{file.adds}</span> <span className="text-destructive">−{file.dels}</span>
        </span>
      </button>
      <div className={cn('grid transition-[grid-template-rows] duration-200 ease-out', open ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]')}>
        <pre className="overflow-hidden font-mono text-[11.5px] leading-5">
          {file.lines.map((line, i) => (
            <div
              key={i}
              className={cn(
                'px-4 break-all whitespace-pre-wrap',
                line.startsWith('+') && 'bg-success/10 text-success',
                line.startsWith('-') && 'bg-destructive/10 text-destructive',
                line.startsWith('@@') && 'text-info bg-info/5 py-0.5',
                !/^[+\-@]/.test(line) && 'text-muted-foreground',
              )}
            >
              {line || ' '}
            </div>
          ))}
        </pre>
      </div>
    </div>
  );
}
