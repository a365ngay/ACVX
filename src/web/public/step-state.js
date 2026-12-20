/* What can be said about a step that is over, from what its CLI reported. Nothing more than that. */

/** Only a step that ended well changed its files. An older saved one has no status: as it was shown before. */
export const applied = (r) => r?.status === undefined || r?.status === 'ok';

/** Lines added and removed, or null when it says nothing about them or did not do it. */
export function changeOf(r) {
  const files = r && applied(r) ? (r.files ?? []).filter((f) => Number.isInteger(f.add)) : [];
  return files.length ? { add: files.reduce((n, f) => n + f.add, 0), del: files.reduce((n, f) => n + (f.del ?? 0), 0) } : null;
}

/** What to say above the changes of a step that did not end well, or null. */
export const changeNote = (r) => (applied(r) || !r.files?.length ? null : r.status === 'refused' ? 'proposed' : 'unsure');
