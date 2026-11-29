import { useEffect, useState } from 'react';
import {
  ArrowRightIcon,
  ArrowRightLeftIcon,
  ChevronDownIcon,
  Columns3Icon,
  GitBranchIcon,
  GitPullRequestIcon,
  MessagesSquareIcon,
  MoonIcon,
  ShieldCheckIcon,
  SunIcon,
  TerminalIcon,
  type LucideIcon,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { TooltipProvider } from '@/components/ui/tooltip';
import { CopyButton } from '@/components/copy-button';
import { Link } from '@/lib/router';
import { useTheme } from '@/lib/theme';
import { cn } from '@/lib/utils';
import HeroDemo from './HeroDemo.tsx';
import { Reveal } from './Reveal.tsx';

const AGENTS = ['Claude Code', 'Codex', 'Gemini CLI', 'Aider', 'OpenCode', 'Any ACP agent'];

const FEATURES: { icon: LucideIcon; title: string; body: string }[] = [
  { icon: Columns3Icon, title: 'Side by side', body: 'One prompt goes to every agent you pick, so you compare real results instead of guessing which agent is best.' },
  { icon: MessagesSquareIcon, title: 'Real conversations', body: 'Keep talking to each agent. Sessions resume, so nothing you already said is lost.' },
  { icon: ShieldCheckIcon, title: 'Approve risky steps', body: 'In Ask mode, agents pause before edits and commands. You can decline any request.' },
  { icon: ArrowRightLeftIcon, title: 'Hand off work', body: 'Let one agent plan and another finish. The next agent starts from the previous one’s branch.' },
  { icon: GitBranchIcon, title: 'Isolated by default', body: 'Each agent works in its own git worktree, so parallel edits never collide with you or each other.' },
  { icon: GitPullRequestIcon, title: 'Ship in one click', body: 'Commit, merge into your checkout, or open a pull request straight from the agent’s panel.' },
];

const STEPS = [
  { title: 'Describe the task', body: 'Write one prompt, pick your agents, and choose how much they may do on their own.' },
  { title: 'Watch and steer', body: 'Follow every agent live, approve what they ask for, and reply when they need direction.' },
  { title: 'Ship the best one', body: 'Compare the diffs, then merge the winner or open a pull request.' },
];

const FAQ = [
  {
    q: 'Do I need new API keys or another subscription?',
    a: 'No. Agent Aggregator runs the coding agents already installed and signed in on your computer, using the plans you already pay for.',
  },
  {
    q: 'Where does my code go?',
    a: 'Nowhere new. The app runs on your machine and only listens on localhost. Each agent sends code to its own provider, exactly as it does when you use it in a terminal.',
  },
  {
    q: 'Which agents are supported?',
    a: 'Claude Code, Codex, Gemini CLI, Aider and OpenCode work out of the box. Any agent that speaks the Agent Client Protocol (ACP), or any CLI, can be added with a few lines in agents.config.json.',
  },
  {
    q: 'Will it mess up my repository?',
    a: 'Not with worktrees turned on. Each agent works on its own agent/* branch, and your checkout only changes when you click Merge.',
  },
];

const INSTALL = ['npm install', 'npm run build', 'npm start'];

export default function Landing() {
  const theme = useTheme();
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  return (
    <TooltipProvider>
      <div className="bg-background min-h-dvh">
        {/* Nav */}
        <header
          className={cn(
            'sticky top-0 z-40 border-b border-transparent transition-[background-color,border-color,backdrop-filter] duration-300',
            scrolled && 'bg-background/80 border-border backdrop-blur-md',
          )}
        >
          <div className="mx-auto flex h-14 max-w-5xl items-center gap-6 px-4 sm:px-6">
            <Link href="/" className="flex items-center gap-2">
              <span className="bg-primary text-primary-foreground grid size-7 place-items-center rounded-lg">
                <TerminalIcon className="size-4" />
              </span>
              <span className="text-sm font-semibold tracking-tight">Agent Aggregator</span>
            </Link>
            <nav className="text-muted-foreground hidden items-center gap-5 text-sm md:flex">
              {[
                ['Features', '#features'],
                ['How it works', '#how'],
                ['Install', '#install'],
                ['FAQ', '#faq'],
              ].map(([label, href]) => (
                <a key={href} href={href} className="hover:text-foreground transition-colors">
                  {label}
                </a>
              ))}
            </nav>
            <div className="ml-auto flex items-center gap-1">
              <Button variant="ghost" size="icon-sm" className="text-muted-foreground" onClick={theme.toggle} aria-label="Toggle theme">
                <span className="relative size-4">
                  <SunIcon className="absolute inset-0 size-4 transition-all duration-300 dark:-rotate-90 dark:scale-0" />
                  <MoonIcon className="absolute inset-0 size-4 scale-0 rotate-90 transition-all duration-300 dark:scale-100 dark:rotate-0" />
                </span>
              </Button>
              <Button size="sm" asChild className="group">
                <Link href="/app">
                  Open app
                  <ArrowRightIcon className="transition-transform duration-200 group-hover:translate-x-0.5" />
                </Link>
              </Button>
            </div>
          </div>
        </header>

        <main>
          {/* Hero */}
          <section className="relative overflow-hidden">
            <div
              aria-hidden
              className="pointer-events-none absolute inset-0 [background-image:radial-gradient(var(--border)_1px,transparent_1px)] [background-size:20px_20px] [mask-image:radial-gradient(ellipse_70%_60%_at_50%_0%,black,transparent)]"
            />
            <div className="relative mx-auto max-w-5xl px-4 pt-20 pb-16 text-center sm:px-6 sm:pt-28">
              <p className="animate-rise text-muted-foreground mx-auto inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs">
                <span className="bg-success size-1.5 rounded-full" />
                Runs locally · Uses the agents you already have
              </p>
              <h1 className="animate-rise mx-auto mt-6 max-w-3xl text-4xl font-semibold tracking-tight text-balance [animation-delay:80ms] sm:text-6xl">
                Every coding agent.
                <br />
                <span className="text-muted-foreground">One window.</span>
              </h1>
              <p className="animate-rise text-muted-foreground mx-auto mt-5 max-w-xl text-base text-balance [animation-delay:160ms] sm:text-lg">
                Send one prompt to Claude Code, Codex, Gemini and more. Watch them work side by side, approve their risky steps, and ship the best result.
              </p>
              <div className="animate-rise mt-8 flex flex-wrap justify-center gap-3 [animation-delay:240ms]">
                <Button size="lg" asChild className="group">
                  <Link href="/app">
                    Open the app
                    <ArrowRightIcon className="transition-transform duration-200 group-hover:translate-x-0.5" />
                  </Link>
                </Button>
                <Button size="lg" variant="outline" asChild>
                  <a href="#install">Install</a>
                </Button>
              </div>
              <div className="animate-rise mx-auto mt-16 max-w-4xl [animation-delay:360ms]">
                <HeroDemo />
              </div>
            </div>
          </section>

          {/* Agents strip */}
          <section className="border-y">
            <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-center gap-x-8 gap-y-3 px-4 py-8 sm:px-6">
              <span className="text-muted-foreground text-xs">Works with</span>
              {AGENTS.map((a) => (
                <span key={a} className="text-muted-foreground hover:text-foreground text-sm font-medium transition-colors">
                  {a}
                </span>
              ))}
            </div>
          </section>

          {/* Features */}
          <section id="features" className="mx-auto max-w-5xl px-4 py-24 sm:px-6">
            <Reveal>
              <SectionTitle eyebrow="Features" title="Stop picking one agent. Run them all." />
            </Reveal>
            <div className="mt-12 grid gap-px overflow-hidden rounded-xl border bg-border sm:grid-cols-2 lg:grid-cols-3">
              {FEATURES.map((f, i) => (
                <div key={f.title} className="group bg-background hover:bg-accent/40 transition-colors duration-300">
                  <Reveal delay={i * 60} className="h-full p-6">
                    <span className="text-foreground grid size-9 place-items-center rounded-lg border transition-transform duration-300 group-hover:-translate-y-0.5 group-hover:rotate-[-4deg]">
                      <f.icon className="size-4" />
                    </span>
                    <h3 className="mt-4 text-sm font-medium">{f.title}</h3>
                    <p className="text-muted-foreground mt-1.5 text-sm leading-relaxed">{f.body}</p>
                  </Reveal>
                </div>
              ))}
            </div>
          </section>

          {/* How it works */}
          <section id="how" className="bg-muted/30 border-y">
            <div className="mx-auto max-w-5xl px-4 py-24 sm:px-6">
              <Reveal>
                <SectionTitle eyebrow="How it works" title="From prompt to pull request in three steps." />
              </Reveal>
              <ol className="mt-12 grid gap-10 sm:grid-cols-3 sm:gap-6">
                {STEPS.map((s, i) => (
                  <Reveal key={s.title} delay={i * 100}>
                    <li className="relative">
                      <div className="flex items-center gap-3">
                        <span className="bg-background grid size-8 place-items-center rounded-full border font-mono text-xs">{i + 1}</span>
                        {i < STEPS.length - 1 && <span className="bg-border hidden h-px flex-1 sm:block" />}
                      </div>
                      <h3 className="mt-4 text-sm font-medium">{s.title}</h3>
                      <p className="text-muted-foreground mt-1.5 text-sm leading-relaxed">{s.body}</p>
                    </li>
                  </Reveal>
                ))}
              </ol>
            </div>
          </section>

          {/* Install */}
          <section id="install" className="mx-auto max-w-5xl px-4 py-24 sm:px-6">
            <div className="grid items-center gap-10 lg:grid-cols-2">
              <Reveal>
                <SectionTitle eyebrow="Install" title="Up and running in a minute." align="left" />
                <p className="text-muted-foreground mt-4 text-sm leading-relaxed">
                  You need Node 22.18 or newer, git, and at least one coding agent installed and signed in. Then start the server from the project folder and open{' '}
                  <span className="text-foreground font-mono">localhost:4000/app</span>.
                </p>
                <ul className="text-muted-foreground mt-6 space-y-2 text-sm">
                  {['No accounts, no telemetry', 'Your existing agent subscriptions', 'Listens on localhost only'].map((t) => (
                    <li key={t} className="flex items-center gap-2">
                      <span className="bg-success size-1.5 rounded-full" />
                      {t}
                    </li>
                  ))}
                </ul>
              </Reveal>
              <Reveal delay={100}>
                <div className="group bg-card relative overflow-hidden rounded-xl border">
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
              </Reveal>
            </div>
          </section>

          {/* FAQ */}
          <section id="faq" className="border-t">
            <div className="mx-auto max-w-3xl px-4 py-24 sm:px-6">
              <Reveal>
                <SectionTitle eyebrow="FAQ" title="Questions, answered." />
              </Reveal>
              <div className="mt-10 divide-y border-y">
                {FAQ.map((f, i) => (
                  <Reveal key={f.q} delay={i * 50}>
                    <details className="group py-4">
                      <summary className="hover:text-foreground/80 flex cursor-pointer list-none items-center justify-between gap-4 text-sm font-medium transition-colors [&::-webkit-details-marker]:hidden">
                        {f.q}
                        <ChevronDownIcon className="text-muted-foreground size-4 shrink-0 transition-transform duration-200 group-open:rotate-180" />
                      </summary>
                      <p className="animate-rise text-muted-foreground mt-3 pr-8 text-sm leading-relaxed">{f.a}</p>
                    </details>
                  </Reveal>
                ))}
              </div>
            </div>
          </section>

          {/* CTA */}
          <section className="border-t">
            <Reveal className="mx-auto max-w-5xl px-4 py-24 text-center sm:px-6">
              <h2 className="text-3xl font-semibold tracking-tight text-balance sm:text-4xl">Put your agents to work, together.</h2>
              <p className="text-muted-foreground mx-auto mt-3 max-w-md text-sm">Start a task in seconds. Keep the best result.</p>
              <Button size="lg" asChild className="group mt-8">
                <Link href="/app">
                  Open the app
                  <ArrowRightIcon className="transition-transform duration-200 group-hover:translate-x-0.5" />
                </Link>
              </Button>
            </Reveal>
          </section>
        </main>

        <footer className="border-t">
          <div className="text-muted-foreground mx-auto flex max-w-5xl flex-col items-center justify-between gap-4 px-4 py-8 text-xs sm:flex-row sm:px-6">
            <div className="flex items-center gap-2">
              <TerminalIcon className="size-3.5" />
              Agent Aggregator · Runs on your machine
            </div>
            <div className="flex gap-5">
              <Link href="/app" className="hover:text-foreground transition-colors">App</Link>
              <a href="#features" className="hover:text-foreground transition-colors">Features</a>
              <a href="#install" className="hover:text-foreground transition-colors">Install</a>
              <a href="#faq" className="hover:text-foreground transition-colors">FAQ</a>
            </div>
          </div>
        </footer>
      </div>
    </TooltipProvider>
  );
}

function SectionTitle({ eyebrow, title, align = 'center' }: { eyebrow: string; title: string; align?: 'center' | 'left' }) {
  return (
    <div className={cn(align === 'center' && 'text-center')}>
      <p className="text-muted-foreground font-mono text-xs tracking-wider uppercase">{eyebrow}</p>
      <h2 className={cn('mt-3 text-2xl font-semibold tracking-tight text-balance sm:text-3xl', align === 'center' && 'mx-auto max-w-xl')}>{title}</h2>
    </div>
  );
}
