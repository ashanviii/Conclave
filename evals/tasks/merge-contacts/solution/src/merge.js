// Merges contact records from several imports. Records with the same email
// (case-insensitive, ignoring surrounding whitespace) are the same person: keep
// the first record's values and fill in fields that are missing, null or ''
// from later duplicates. The output keeps the order in which each person first
// appeared. The input records are not modified.
export function mergeContacts(records) {
  const out = [];
  const byEmail = new Map();
  for (const r of records) {
    const key = typeof r.email === 'string' ? r.email.trim().toLowerCase() : '';
    const existing = key ? byEmail.get(key) : undefined;
    if (!existing) {
      const copy = { ...r };
      out.push(copy);
      if (key) byEmail.set(key, copy);
      continue;
    }
    for (const [field, value] of Object.entries(r)) {
      const cur = existing[field];
      if (cur === undefined || cur === null || cur === '') existing[field] = value;
    }
  }
  return out;
}
