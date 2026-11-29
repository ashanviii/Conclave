// Minimal newline-delimited JSON-RPC 2.0 connection (the transport ACP uses over stdio).
import type { Readable, Writable } from 'node:stream';

type Id = number | string;

interface RpcMessage {
  jsonrpc: '2.0';
  id?: Id;
  method?: string;
  params?: unknown;
  result?: unknown;
  error?: { code: number; message: string; data?: unknown };
}

export interface RpcHandlers {
  onRequest: (method: string, params: unknown) => Promise<unknown>;
  onNotification: (method: string, params: unknown) => void;
}

export class RpcError extends Error {
  readonly code: number;
  constructor(code: number, message: string) {
    super(message);
    this.code = code;
  }
}

export class JsonRpcConnection {
  private nextId = 1;
  private pending = new Map<Id, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();
  private closedError: Error | null = null;
  private readonly output: Writable;
  private readonly handlers: RpcHandlers;

  constructor(input: Readable, output: Writable, handlers: RpcHandlers) {
    this.output = output;
    this.handlers = handlers;
    let buf = '';
    input.setEncoding('utf8');
    input.on('data', (chunk: string) => {
      buf += chunk;
      const lines = buf.split('\n');
      buf = lines.pop() ?? '';
      for (const line of lines) if (line.trim()) this.handleLine(line);
    });
    output.on('error', () => {});
  }

  get closed(): boolean {
    return this.closedError !== null;
  }

  request<T = unknown>(method: string, params: unknown): Promise<T> {
    if (this.closedError) return Promise.reject(this.closedError);
    const id = this.nextId++;
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, { resolve: resolve as (v: unknown) => void, reject });
      this.send({ jsonrpc: '2.0', id, method, params });
    });
  }

  notify(method: string, params: unknown): void {
    if (!this.closedError) this.send({ jsonrpc: '2.0', method, params });
  }

  /** Fail all in-flight requests (call when the process exits). */
  close(reason: Error): void {
    if (this.closedError) return;
    this.closedError = reason;
    for (const p of this.pending.values()) p.reject(reason);
    this.pending.clear();
  }

  private send(msg: RpcMessage): void {
    this.output.write(`${JSON.stringify(msg)}\n`);
  }

  private handleLine(line: string): void {
    let msg: RpcMessage;
    try {
      msg = JSON.parse(line) as RpcMessage;
    } catch {
      return; // agents sometimes print non-protocol noise on stdout
    }
    if (msg.method && msg.id !== undefined) {
      const id = msg.id;
      this.handlers
        .onRequest(msg.method, msg.params)
        .then((result) => this.send({ jsonrpc: '2.0', id, result: result ?? null }))
        .catch((err: Error) =>
          this.send({ jsonrpc: '2.0', id, error: { code: err instanceof RpcError ? err.code : -32603, message: err.message } }),
        );
    } else if (msg.method) {
      this.handlers.onNotification(msg.method, msg.params);
    } else if (msg.id !== undefined) {
      const p = this.pending.get(msg.id);
      if (!p) return;
      this.pending.delete(msg.id);
      if (msg.error) p.reject(new RpcError(msg.error.code, msg.error.message));
      else p.resolve(msg.result);
    }
  }
}
