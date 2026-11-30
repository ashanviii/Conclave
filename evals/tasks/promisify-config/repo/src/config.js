import fs from 'node:fs';

export function loadConfig(file, cb) {
  fs.readFile(file, 'utf8', (err, text) => {
    if (err) return cb(err);
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      return cb(new Error(`Invalid JSON in ${file}`));
    }
    cb(null, { port: 3000, host: 'localhost', ...data });
  });
}
