const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escape = (s) => String(s).replace(/[&<>"']/g, (c) => ESCAPES[c]);

function tokenize(tpl) {
  const tokens = [];
  const re = /\{\{\{\s*([^}]+?)\s*\}\}\}|\{\{\s*([^}]+?)\s*\}\}/g;
  let last = 0;
  let m;
  while ((m = re.exec(tpl))) {
    if (m.index > last) tokens.push({ type: 'text', value: tpl.slice(last, m.index) });
    if (m[1] !== undefined) tokens.push({ type: 'raw', path: m[1] });
    else {
      const t = m[2];
      let mm;
      if ((mm = /^#(each|if)\s+(\S+)$/.exec(t))) tokens.push({ type: 'open', block: mm[1], path: mm[2] });
      else if ((mm = /^\/(each|if)$/.exec(t))) tokens.push({ type: 'close', block: mm[1] });
      else if (t === 'else') tokens.push({ type: 'else' });
      else tokens.push({ type: 'var', path: t });
    }
    last = re.lastIndex;
  }
  if (last < tpl.length) tokens.push({ type: 'text', value: tpl.slice(last) });
  return tokens;
}

function parse(tokens) {
  const root = { type: 'root', children: [] };
  const stack = [{ node: root, list: root.children }];
  for (const tok of tokens) {
    const top = stack[stack.length - 1];
    if (tok.type === 'open') {
      const node = { type: tok.block, path: tok.path, children: [], elseChildren: [] };
      top.list.push(node);
      stack.push({ node, list: node.children });
    } else if (tok.type === 'else') {
      if (top.node.type !== 'if') throw new Error('{{else}} outside of {{#if}}');
      top.list = top.node.elseChildren;
    } else if (tok.type === 'close') {
      if (top.node.type !== tok.block) throw new Error(`Unexpected {{/${tok.block}}}`);
      stack.pop();
    } else top.list.push(tok);
  }
  if (stack.length > 1) throw new Error(`Unclosed {{#${stack[stack.length - 1].node.type}}}`);
  return root.children;
}

const get = (obj, keys) => keys.reduce((o, k) => (o == null ? undefined : o[k]), obj);

function lookup(scopes, path) {
  if (path === '@index') return scopes[0].index;
  const keys = path.split('.');
  if (keys[0] === 'this') return get(scopes[0].value, keys.slice(1));
  for (const scope of scopes) {
    const v = scope.value;
    if (v != null && typeof v === 'object' && keys[0] in v) return get(v, keys);
  }
  return undefined;
}

function renderNodes(nodes, scopes) {
  let out = '';
  for (const n of nodes) {
    if (n.type === 'text') out += n.value;
    else if (n.type === 'var' || n.type === 'raw') {
      const v = lookup(scopes, n.path);
      if (v != null) out += n.type === 'raw' ? String(v) : escape(v);
    } else if (n.type === 'each') {
      const list = lookup(scopes, n.path);
      if (Array.isArray(list)) list.forEach((item, index) => (out += renderNodes(n.children, [{ value: item, index }, ...scopes])));
    } else if (n.type === 'if') {
      const v = lookup(scopes, n.path);
      const truthy = Array.isArray(v) ? v.length > 0 : Boolean(v);
      out += renderNodes(truthy ? n.children : n.elseChildren, scopes);
    }
  }
  return out;
}

/** Render a {{mustache}}-style template. */
export function render(template, data) {
  return renderNodes(parse(tokenize(template)), [{ value: data }]);
}
