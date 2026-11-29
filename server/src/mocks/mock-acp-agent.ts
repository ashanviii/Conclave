// A fake ACP (Agent Client Protocol) agent for demos and tests. Speaks JSON-RPC
// over stdio: streams text, publishes a plan, asks permission, and writes a file
// through the client's fs/write_text_file method. Keeps state across turns.
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { JsonRpcConnection, RpcError } from '../jsonrpc.ts';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const delay = Number(process.env.MOCK_AGENT_DELAY_MS ?? 200);

interface Session {
  cwd: string;
  turns: number;
  cancelled: boolean;
}
const sessions = new Map<string, Session>();

const conn: JsonRpcConnection = new JsonRpcConnection(process.stdin, process.stdout, {
  onNotification: (method, params) => {
    if (method === 'session/cancel') {
      const s = sessions.get((params as { sessionId: string }).sessionId);
      if (s) s.cancelled = true;
    }
  },
  onRequest: async (method, params) => {
    switch (method) {
      case 'initialize':
        return {
          protocolVersion: 1,
          agentCapabilities: { loadSession: false, promptCapabilities: { image: false, audio: false, embeddedContext: false } },
          agentInfo: { name: 'mock-acp-agent', version: '1.0.0' },
          authMethods: [],
        };
      case 'session/new': {
        const sessionId = randomUUID();
        sessions.set(sessionId, { cwd: (params as { cwd: string }).cwd, turns: 0, cancelled: false });
        return { sessionId };
      }
      case 'session/prompt':
        return prompt(params as { sessionId: string; prompt: { type: string; text?: string }[] });
      default:
        throw new RpcError(-32601, `Unknown method ${method}`);
    }
  },
});

const update = (sessionId: string, u: Record<string, unknown>) => conn.notify('session/update', { sessionId, update: u });

async function prompt({ sessionId, prompt: blocks }: { sessionId: string; prompt: { type: string; text?: string }[] }) {
  const s = sessions.get(sessionId);
  if (!s) throw new RpcError(-32602, 'Unknown session');
  s.turns += 1;
  s.cancelled = false;
  const text = blocks.map((b) => b.text ?? '').join('\n').trim();
  if (/\bfail\b/i.test(text.split('\n')[0] ?? '')) throw new RpcError(-32000, 'Mock ACP agent was asked to fail');

  update(sessionId, { sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text: 'Reading the request and planning the change.' } });
  await sleep(delay);
  for (const word of `This is message #${s.turns} in this session. You asked: "${text.slice(0, 100)}". `.split(/(?<= )/)) {
    update(sessionId, { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: word } });
    await sleep(delay / 10);
  }
  update(sessionId, {
    sessionUpdate: 'plan',
    entries: [
      { content: 'Read the request', status: 'completed', priority: 'high' },
      { content: 'Write MOCK_ACP_NOTES.md', status: 'in_progress', priority: 'high' },
      { content: 'Report back', status: 'pending', priority: 'medium' },
    ],
  });

  const file = path.join(s.cwd, 'MOCK_ACP_NOTES.md');
  const toolCallId = `call-${s.turns}`;
  update(sessionId, { sessionUpdate: 'tool_call', toolCallId, title: 'Write MOCK_ACP_NOTES.md', kind: 'edit', status: 'pending', locations: [{ path: file }] });

  const permission = await conn.request<{ outcome: { outcome: string; optionId?: string } }>('session/request_permission', {
    sessionId,
    toolCall: { toolCallId, title: 'Write MOCK_ACP_NOTES.md', locations: [{ path: file }] },
    options: [
      { optionId: 'allow', name: 'Allow', kind: 'allow_once' },
      { optionId: 'reject', name: 'Reject', kind: 'reject_once' },
    ],
  });
  if (s.cancelled || permission.outcome.outcome === 'cancelled') return { stopReason: 'cancelled' };

  if (permission.outcome.optionId === 'allow') {
    try {
      await conn.request('fs/write_text_file', {
        sessionId,
        path: file,
        content: `# Mock ACP notes\n\nTurn ${s.turns}: ${text}\n`,
      });
      update(sessionId, { sessionUpdate: 'tool_call_update', toolCallId, status: 'completed', content: [{ type: 'content', content: { type: 'text', text: 'File written.' } }] });
    } catch (err) {
      update(sessionId, { sessionUpdate: 'tool_call_update', toolCallId, status: 'failed', content: [{ type: 'content', content: { type: 'text', text: (err as Error).message } }] });
    }
  } else {
    update(sessionId, { sessionUpdate: 'tool_call_update', toolCallId, status: 'failed', content: [{ type: 'content', content: { type: 'text', text: 'Permission rejected; file not written.' } }] });
  }
  await sleep(delay);
  update(sessionId, { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'Done.' } });
  return { stopReason: 'end_turn' };
}
