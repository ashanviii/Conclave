// A fake one-shot coding agent used for demos and tests. Reads the prompt from stdin.
// Usage: node mock-cli-agent.ts <plan|edit>
import fs from 'node:fs';
import path from 'node:path';

const mode = process.argv[2] ?? 'plan';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const delay = Number(process.env.MOCK_AGENT_DELAY_MS ?? 250);

let prompt = '';
process.stdin.setEncoding('utf8');
for await (const chunk of process.stdin) prompt += chunk;
prompt = prompt.trim();

const firstLine = prompt.split('\n')[0] ?? '';
const steps = [
  `Received prompt (${prompt.length} chars): "${firstLine.slice(0, 120)}"`,
  `Working directory: ${process.cwd()}`,
  'Scanning repository structure...',
  `Found ${fs.readdirSync(process.cwd()).length} entries at top level.`,
  'Plan: understand the request, locate the code, make the change, verify.',
];

for (const line of steps) {
  console.log(line);
  await sleep(delay);
}

if (/\bfail\b/i.test(firstLine)) {
  console.error('Mock agent was asked to fail. Exiting with code 1.');
  process.exit(1);
}

if (mode === 'edit') {
  const file = path.join(process.cwd(), 'MOCK_AGENT_NOTES.md');
  fs.writeFileSync(file, `# Mock agent notes\n\nPrompt:\n\n${prompt}\n\nGenerated at ${new Date().toISOString()}\n`);
  console.log(`Wrote ${path.basename(file)}`);
} else {
  console.log('Read-only mode: no files modified.');
}
await sleep(delay);
console.log('Done.');
