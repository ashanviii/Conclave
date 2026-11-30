const UNITS = { ms: 1, s: 1000, m: 60_000, h: 3_600_000, d: 86_400_000 };

export function parseDuration(input) {
  const str = String(input ?? '').trim();
  if (!str) throw new Error('Invalid duration: empty');
  const re = /\s*(\d+(?:\.\d+)?)(ms|s|m|h|d)\s*/y;
  let total = 0;
  let pos = 0;
  while (pos < str.length) {
    re.lastIndex = pos;
    const m = re.exec(str);
    if (!m) throw new Error(`Invalid duration: ${input}`);
    total += parseFloat(m[1]) * UNITS[m[2]];
    pos = re.lastIndex;
  }
  return Math.round(total);
}
