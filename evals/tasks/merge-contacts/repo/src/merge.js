// Merges contact records from several imports. Records with the same email
// (case-insensitive, ignoring surrounding whitespace) are the same person: keep
// the first record's values and fill in fields that are missing, null or ''
// from later duplicates. The output keeps the order in which each person first
// appeared. The input records are not modified.
export function mergeContacts(records) {
  const out = [];
  for (const r of records) {
    const existing = out.find((o) => o.email.trim().toLowerCase() === r.email.trim().toLowerCase());
    if (!existing) {
      out.push({ ...r });
      continue;
    }
    for (const [key, value] of Object.entries(r)) {
      if (existing[key] === undefined || existing[key] === null || existing[key] === '') existing[key] = value;
    }
  }
  return out;
}
