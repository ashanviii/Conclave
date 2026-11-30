// Shown at /app on the hosted website. The app needs the Conclave server,
// which runs agent CLIs on your own machine, so it can't be hosted.
import { ArrowLeftIcon, GithubIcon, TerminalIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { CopyButton } from '@/components/copy-button';
import { TooltipProvider } from '@/components/ui/tooltip';
import { Link } from '@/lib/router';
import { INSTALL, REPO_URL } from './install.ts';

export default function RunLocally() {
  return (
    <TooltipProvider>
      <div className="bg-background text-foreground grid min-h-dvh place-items-center px-4 py-16">
        <main className="w-full max-w-xl">
          <Link href="/" className="mb-10 flex items-center gap-2">
            <span className="bg-primary text-primary-foreground grid size-7 place-items-center rounded-lg">
              <TerminalIcon className="size-4" />
            </span>
            <span className="text-sm font-semibold tracking-tight">Conclave</span>
          </Link>
          <h1 className="text-3xl font-semibold tracking-tight text-balance">Conclave runs on your machine</h1>
          <p className="text-muted-foreground mt-3 text-sm leading-relaxed">
            The app starts coding agents like Claude Code and Codex as local processes, gives each one its own git worktree in your repository, and uses your existing
            agent sign-ins. That can't happen on a web server, so there is no hosted version. Install it once, then open{' '}
            <span className="text-foreground font-mono">localhost:4000/app</span>.
          </p>
  
          <div className="bg-card relative mt-8 overflow-hidden rounded-xl border">
            <div className="text-muted-foreground flex h-9 items-center border-b px-4 text-xs">Terminal</div>
            <pre className="overflow-x-auto p-4 font-mono text-sm leading-7">
              {INSTALL.map((c) => (
                <div key={c}>
                  <span className="text-muted-foreground select-none">$ </span>
                  {c}
                </div>
              ))}
            </pre>
            <CopyButton text={INSTALL.join('\n')} className="absolute top-1.5 right-2" />
          </div>
          <p className="text-muted-foreground mt-3 text-xs">Needs Node 22.18 or newer, git, and at least one coding agent installed and signed in.</p>
  
          <div className="mt-8 flex flex-wrap gap-3">
            <Button asChild>
              <a href={REPO_URL} target="_blank" rel="noreferrer">
                <GithubIcon />
                View on GitHub
              </a>
            </Button>
            <Button asChild variant="outline">
              <Link href="/">
                <ArrowLeftIcon />
                Back to home
              </Link>
            </Button>
          </div>
        </main>
      </div>
    </TooltipProvider>
  );
}
