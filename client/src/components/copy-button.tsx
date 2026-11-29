import { useEffect, useState } from 'react';
import { CheckIcon, CopyIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Tip } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';

/** Copy icon that morphs into a check for a moment after copying. */
export function CopyButton({ text, className }: { text: string; className?: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), 1400);
    return () => clearTimeout(t);
  }, [copied]);
  return (
    <Tip content={copied ? 'Copied' : 'Copy'}>
      <Button
        variant="ghost"
        size="icon-xs"
        className={cn('size-6 text-muted-foreground', className)}
        onClick={() => {
          void navigator.clipboard?.writeText(text).then(() => setCopied(true)).catch(() => {});
        }}
      >
        <span className="relative size-3.5">
          <CopyIcon className={cn('absolute inset-0 size-3.5 transition-all duration-200', copied ? 'scale-50 opacity-0' : 'scale-100 opacity-100')} />
          <CheckIcon className={cn('absolute inset-0 size-3.5 text-success transition-all duration-200', copied ? 'scale-100 opacity-100' : 'scale-50 opacity-0')} />
        </span>
        <span className="sr-only">Copy</span>
      </Button>
    </Tip>
  );
}
