const VERSION = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/;
const PARTIAL = /^v?(\d+|[xX*])(?:\.(\d+|[xX*]))?(?:\.(\d+|[xX*]))?(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/;
const ZERO = ['0']; // marks synthetic upper bounds like <2.0.0-0

const V = (major, minor, patch, pre = []) => ({ major, minor, patch, pre });

function parse(version) {
  const m = VERSION.exec(String(version).trim());
  if (!m) throw new TypeError(`Invalid version: ${version}`);
  return V(+m[1], +m[2], +m[3], m[4] ? m[4].split('.') : []);
}

function partial(s) {
  const m = PARTIAL.exec(s);
  if (!m) throw new TypeError(`Invalid range part: ${s}`);
  const num = (x) => (x === undefined || /^[xX*]$/.test(x) ? null : +x);
  return { major: num(m[1]), minor: num(m[2]), patch: num(m[3]), pre: m[4] ? m[4].split('.') : [] };
}

function comparePre(a, b) {
  if (!a.length && !b.length) return 0;
  if (!a.length) return 1;
  if (!b.length) return -1;
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    if (a[i] === undefined) return -1;
    if (b[i] === undefined) return 1;
    const an = /^\d+$/.test(a[i]);
    const bn = /^\d+$/.test(b[i]);
    if (an && bn) {
      if (+a[i] !== +b[i]) return +a[i] < +b[i] ? -1 : 1;
    } else if (an) return -1;
    else if (bn) return 1;
    else if (a[i] !== b[i]) return a[i] < b[i] ? -1 : 1;
  }
  return 0;
}

function compare(a, b) {
  return Math.sign(a.major - b.major) || Math.sign(a.minor - b.minor) || Math.sign(a.patch - b.patch) || comparePre(a.pre, b.pre);
}

/** Turn one range token (e.g. "^1.2", ">=1.2.3", "1.x") into plain comparators. */
function desugar(token) {
  const [, op = '', rest] = /^(>=|<=|>|<|=|\^|~)?(.*)$/.exec(token);
  const { major: M, minor: m, patch: p, pre } = partial(rest);
  if (M === null) return [];
  const full = m !== null && p !== null;
  switch (op) {
    case '^': {
      const hi = M > 0 || m === null ? V(M + 1, 0, 0, ZERO) : m > 0 || p === null ? V(0, m + 1, 0, ZERO) : V(0, 0, p + 1, ZERO);
      return [{ op: '>=', v: V(M, m ?? 0, p ?? 0, pre) }, { op: '<', v: hi }];
    }
    case '~':
      return [{ op: '>=', v: V(M, m ?? 0, p ?? 0, pre) }, { op: '<', v: m === null ? V(M + 1, 0, 0, ZERO) : V(M, m + 1, 0, ZERO) }];
    case '':
    case '=':
      if (full) return [{ op: '=', v: V(M, m, p, pre) }];
      return m === null
        ? [{ op: '>=', v: V(M, 0, 0) }, { op: '<', v: V(M + 1, 0, 0, ZERO) }]
        : [{ op: '>=', v: V(M, m, 0) }, { op: '<', v: V(M, m + 1, 0, ZERO) }];
    case '>':
      if (full) return [{ op: '>', v: V(M, m, p, pre) }];
      return [{ op: '>=', v: m === null ? V(M + 1, 0, 0) : V(M, m + 1, 0) }];
    case '>=':
      return [{ op: '>=', v: V(M, m ?? 0, p ?? 0, pre) }];
    case '<':
      if (full) return [{ op: '<', v: V(M, m, p, pre) }];
      return [{ op: '<', v: V(M, m ?? 0, 0, ZERO) }];
    case '<=':
      if (full) return [{ op: '<=', v: V(M, m, p, pre) }];
      return [{ op: '<', v: m === null ? V(M + 1, 0, 0, ZERO) : V(M, m + 1, 0, ZERO) }];
  }
  return [];
}

function hyphen(a, b) {
  const lo = partial(a);
  const hi = partial(b);
  const out = [];
  if (lo.major !== null) out.push({ op: '>=', v: V(lo.major, lo.minor ?? 0, lo.patch ?? 0, lo.pre) });
  if (hi.major !== null) {
    if (hi.minor === null) out.push({ op: '<', v: V(hi.major + 1, 0, 0, ZERO) });
    else if (hi.patch === null) out.push({ op: '<', v: V(hi.major, hi.minor + 1, 0, ZERO) });
    else out.push({ op: '<=', v: V(hi.major, hi.minor, hi.patch, hi.pre) });
  }
  return out;
}

function matches(v, c) {
  const d = compare(v, c.v);
  switch (c.op) {
    case '=': return d === 0;
    case '>': return d > 0;
    case '>=': return d >= 0;
    case '<': return d < 0;
    default: return d <= 0;
  }
}

function satisfiesSet(v, set) {
  if (!set.every((c) => matches(v, c))) return false;
  if (!v.pre.length) return true;
  return set.some((c) => c.v.pre.length && c.v.pre !== ZERO && c.v.major === v.major && c.v.minor === v.minor && c.v.patch === v.patch);
}

export function satisfies(version, range) {
  const v = parse(version);
  const sets = String(range ?? '').split('||').map((raw) => {
    const s = raw.trim();
    const h = /^(\S+)\s+-\s+(\S+)$/.exec(s);
    if (h) return hyphen(h[1], h[2]);
    if (!s) return [];
    return s.replace(/(>=|<=|>|<|=|\^|~)\s+/g, '$1').split(/\s+/).flatMap(desugar);
  });
  return sets.some((set) => satisfiesSet(v, set));
}
