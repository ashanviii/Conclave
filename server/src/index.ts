import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import express, { type Request, type Response } from 'express';
import { WebSocketServer, type WebSocket } from 'ws';
import type { ServerConfig, ServerEvent, TaskWithRuns } from '@aggregator/contracts';
import { Store } from './store.ts';
import { Orchestrator, HttpError, summary } from './orchestrator.ts';
import { ROOT, commandExists, listAgents, publicAgent } from './agents.ts';

export function createServer({ dataDir = process.env.DATA_DIR || path.join(ROOT, 'data') } = {}) {
  const store = new Store(dataDir);
  const orch = new Orchestrator({ store, dataDir });
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  type Handler = (req: Request, res: Response) => unknown;
  const wrap = (fn: Handler) => (req: Request, res: Response) => {
    Promise.resolve()
      .then(() => fn(req, res))
      .catch((err: Error) => res.status(err instanceof HttpError ? err.status : 500).json({ error: err.message }));
  };
  const id = (req: Request) => String(req.params.id);

  app.get('/api/health', (_req, res) => res.json({ ok: true }));

  app.get('/api/agents', wrap(async (req, res) => {
    const agents = await listAgents({ refresh: req.query.refresh === '1' });
    res.json(agents.map(publicAgent));
  }));

  app.get('/api/config', wrap(async (_req, res) => {
    const config: ServerConfig = {
      defaultCwd: process.env.DEFAULT_CWD || process.env.INIT_CWD || ROOT,
      home: os.homedir(),
      ghAvailable: Boolean(await commandExists('gh')),
    };
    res.json(config);
  }));

  app.get('/api/tasks', (_req, res) => {
    const tasks: TaskWithRuns[] = store.listTasks().map((t) => ({ ...t, runs: store.runsForTask(t.id).map(summary) }));
    res.json(tasks);
  });

  app.get('/api/tasks/:id', wrap((req, res) => {
    const task = store.getTask(id(req));
    if (!task) throw new HttpError(404, 'Task not found');
    res.json({ ...task, runs: store.runsForTask(task.id) });
  }));

  app.post('/api/tasks', wrap(async (req, res) => {
    const task = await orch.createTask(req.body ?? {});
    res.status(201).json({ ...task, runs: store.runsForTask(task.id).map(summary) });
  }));

  app.delete('/api/tasks/:id', wrap(async (req, res) => {
    await orch.deleteTask(id(req));
    res.status(204).end();
  }));

  app.post('/api/runs/:id/cancel', wrap((req, res) => res.json(orch.cancel(id(req)))));
  app.post('/api/runs/:id/rerun', wrap(async (req, res) => res.status(201).json(await orch.rerun(id(req)))));
  app.post('/api/runs/:id/messages', wrap(async (req, res) => res.json(await orch.sendMessage(id(req), req.body?.prompt))));
  app.post('/api/runs/:id/handoff', wrap(async (req, res) => res.status(201).json(await orch.handoff(id(req), req.body ?? {}))));
  app.post('/api/runs/:id/approval', wrap((req, res) => res.json(orch.respondApproval(id(req), req.body ?? {}))));
  app.get('/api/runs/:id/diff', wrap(async (req, res) => res.json(await orch.diff(id(req)))));
  app.post('/api/runs/:id/commit', wrap(async (req, res) => res.json(await orch.commit(id(req), req.body?.message))));
  app.post('/api/runs/:id/merge', wrap(async (req, res) => res.json(await orch.merge(id(req)))));
  app.post('/api/runs/:id/pr', wrap(async (req, res) => res.json(await orch.createPr(id(req)))));

  // Serve the built client in production.
  const dist = path.join(ROOT, 'client', 'dist');
  if (fs.existsSync(dist)) {
    // Hashed assets are immutable; index.html must always be fresh so it points at current chunks.
    app.use('/assets', express.static(path.join(dist, 'assets'), { immutable: true, maxAge: '1y', fallthrough: false }));
    app.use(express.static(dist, { index: false }));
    app.get(/^(?!\/api|\/ws|\/assets\/).*/, (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(path.join(dist, 'index.html'));
    });
  }

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });
  const send = (ws: WebSocket, event: ServerEvent) => ws.send(JSON.stringify(event));
  const broadcast = (event: ServerEvent) => {
    for (const ws of wss.clients) if (ws.readyState === ws.OPEN) send(ws, event);
  };
  orch.on('task', (payload) => broadcast({ type: 'task', payload }));
  orch.on('task:deleted', (payload) => broadcast({ type: 'task:deleted', payload }));
  orch.on('run', (payload) => broadcast({ type: 'run', payload }));
  orch.on('output', (payload) => broadcast({ type: 'output', payload }));
  wss.on('connection', (ws) => send(ws, { type: 'hello', payload: { at: Date.now() } }));

  const close = () => {
    orch.shutdown();
    store.flushNow();
    for (const ws of wss.clients) ws.terminate();
    wss.close();
    server.close();
  };
  return { app, server, store, orch, close };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const port = Number(process.env.PORT || 4000);
  // Bind to localhost only: this server launches processes on your machine.
  const host = process.env.HOST || '127.0.0.1';
  const { server, close } = createServer();
  server.listen(port, host, () => console.log(`[server] Agent Aggregator on http://${host}:${port}`));
  const stop = () => {
    close();
    process.exit(0);
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}
