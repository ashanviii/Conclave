import fs from 'node:fs/promises';

export async function loadConfig(file) {
  const text = await fs.readFile(file, 'utf8');
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error(`Invalid JSON in ${file}`);
  }
  if ('port' in data && !(Number.isInteger(data.port) && data.port >= 1 && data.port <= 65535)) {
    throw new Error(`Invalid port in ${file}`);
  }
  return { port: 3000, host: 'localhost', ...data };
}
