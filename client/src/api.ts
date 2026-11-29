import type {
  AgentInfo,
  ApprovalResponse,
  CreateTaskRequest,
  DiffResult,
  GitActionResult,
  HandoffRequest,
  Run,
  RunSummary,
  ServerConfig,
  ServerEvent,
  TaskWithRuns,
} from '@aggregator/contracts';

async function request<T>(method: string, url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: body === undefined ? undefined : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (res.status === 204) return null as T;
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(data.error || `${res.status} ${res.statusText}`);
  return data;
}

export const api = {
  agents: (refresh?: boolean) => request<AgentInfo[]>('GET', `/api/agents${refresh ? '?refresh=1' : ''}`),
  config: () => request<ServerConfig>('GET', '/api/config'),
  tasks: () => request<TaskWithRuns[]>('GET', '/api/tasks'),
  task: (id: string) => request<TaskWithRuns<Run>>('GET', `/api/tasks/${id}`),
  createTask: (body: CreateTaskRequest) => request<TaskWithRuns>('POST', '/api/tasks', body),
  deleteTask: (id: string) => request<null>('DELETE', `/api/tasks/${id}`),
  cancelRun: (id: string) => request<RunSummary>('POST', `/api/runs/${id}/cancel`),
  rerun: (id: string) => request<RunSummary>('POST', `/api/runs/${id}/rerun`),
  sendMessage: (id: string, prompt: string) => request<RunSummary>('POST', `/api/runs/${id}/messages`, { prompt }),
  handoff: (id: string, body: HandoffRequest) => request<RunSummary>('POST', `/api/runs/${id}/handoff`, body),
  respondApproval: (id: string, body: ApprovalResponse) => request<RunSummary>('POST', `/api/runs/${id}/approval`, body),
  diff: (id: string) => request<DiffResult>('GET', `/api/runs/${id}/diff`),
  commit: (id: string, message?: string) => request<GitActionResult>('POST', `/api/runs/${id}/commit`, { message }),
  merge: (id: string) => request<GitActionResult>('POST', `/api/runs/${id}/merge`),
  createPr: (id: string) => request<GitActionResult>('POST', `/api/runs/${id}/pr`),
};

/** Auto-reconnecting WebSocket. Returns a disposer. */
export function connectLive(onEvent: (e: ServerEvent) => void, onStatus: (connected: boolean) => void): () => void {
  let ws: WebSocket | undefined;
  let closed = false;
  let retry = 0;
  const open = () => {
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    ws = new WebSocket(`${proto}://${location.host}/ws`);
    ws.onopen = () => {
      retry = 0;
      onStatus(true);
    };
    ws.onmessage = (e) => onEvent(JSON.parse(e.data as string) as ServerEvent);
    ws.onclose = () => {
      onStatus(false);
      if (!closed) setTimeout(open, Math.min(5000, 500 * 2 ** retry++));
    };
  };
  open();
  return () => {
    closed = true;
    ws?.close();
  };
}
