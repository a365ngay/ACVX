import { fileURLToPath } from 'node:url';

/**
 * The folder a file: URI names, or null. A Windows URI (file:///d%3A/x) stays a Windows path on any
 * system, so history copied from another machine keeps its project; its drive letter is upper case.
 */
export function fileUriPath(uri) {
  if (!uri || !String(uri).startsWith('file:')) return null;
  try {
    const windows = /^file:\/\/\/[a-z](?::|%3a)(?:\/|$)/i.test(uri) || process.platform === 'win32';
    const p = fileURLToPath(uri, { windows });
    return /^[a-z]:/.test(p) ? p[0].toUpperCase() + p.slice(1) : p;
  } catch { return null; }
}
