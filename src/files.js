// Where a project's files live.
//
// Everything SlopChop reads or writes in a project goes through one of
// these, so the same code can run against a working tree on disk or against
// files held in memory. The CLI uses disk. Anything that wants to run
// SlopChop somewhere without a working tree (a server reading a repository
// through an API, a test) loads the files it needs into memory, runs the
// same functions, and takes the result from `changes()`.
//
// The interface is synchronous on purpose. Fetching is the host's business
// and happens before a run; the run itself never waits on a network.
//
// Paths may be absolute or relative to the store's root. Contents are UTF-8
// text: SlopChop never reads anything else from a project.

import fs from 'node:fs';
import path from 'node:path';

/**
 * A store over a directory on disk. Writes create any missing directories.
 * Paths outside `root` are allowed (SLOPCHOP_DRAFTS_DIR may point there).
 */
export function diskFiles(root) {
  const base = path.resolve(root);
  const at = (p) => path.resolve(base, p);
  return {
    kind: 'disk',
    root: base,
    read: (p) => fs.readFileSync(at(p), 'utf8'),
    exists: (p) => fs.existsSync(at(p)),
    isFile: (p) => { try { return fs.statSync(at(p)).isFile(); } catch { return false; } },
    write(p, text) {
      fs.mkdirSync(path.dirname(at(p)), { recursive: true });
      fs.writeFileSync(at(p), text);
    },
    append(p, text) {
      fs.mkdirSync(path.dirname(at(p)), { recursive: true });
      fs.appendFileSync(at(p), text);
    },
    remove(p) { try { fs.unlinkSync(at(p)); } catch (e) { if (e.code !== 'ENOENT') throw e; } },
    /** A directory's entries as { name, dir }, or [] when it is not there. */
    list(p) {
      try {
        return fs.readdirSync(at(p), { withFileTypes: true })
          .filter((e) => e.isDirectory() || e.isFile())
          .map((e) => ({ name: e.name, dir: e.isDirectory() }));
      } catch { return []; }
    },
    removeDir(p) { try { fs.rmdirSync(at(p)); } catch { /* not empty, or gone */ } },
  };
}

/**
 * A store held in memory, for running SlopChop without a working tree.
 *
 * `initial` maps repo-relative posix paths to their text. A path whose value
 * is null is known to exist but was not loaded: it lists and counts as
 * there, and reading it throws an error with code 'NOT_LOADED'. That lets a
 * host load a repository's whole tree of paths cheaply, ask which files are
 * in scope, and fetch only those.
 *
 * Directories are implied by the paths under them, as in git.
 */
export function memoryFiles(initial = {}, { root = '/repo' } = {}) {
  const base = path.resolve(root);
  const original = new Map(Object.entries(initial));
  const now = new Map(original);

  const key = (p) => {
    const rel = path.relative(base, path.resolve(base, p)).split(path.sep).join('/');
    if (rel.startsWith('..') || path.isAbsolute(rel)) {
      const err = new Error(`${p} is outside the project`);
      err.code = 'OUTSIDE';
      throw err;
    }
    return rel;
  };
  const missing = (p) => Object.assign(new Error(`ENOENT: no such file, '${p}'`), { code: 'ENOENT' });

  const store = {
    kind: 'memory',
    root: base,
    read(p) {
      const k = key(p);
      if (!now.has(k)) throw missing(p);
      const v = now.get(k);
      if (v === null) throw Object.assign(new Error(`${k} was not loaded`), { code: 'NOT_LOADED' });
      return v;
    },
    exists(p) {
      let k;
      try { k = key(p); } catch { return false; }
      if (now.has(k)) return true;
      const prefix = k === '' ? '' : `${k}/`;
      for (const f of now.keys()) if (f.startsWith(prefix)) return true;
      return false;
    },
    isFile(p) {
      try { return now.has(key(p)); } catch { return false; }
    },
    write(p, text) { now.set(key(p), String(text)); },
    append(p, text) {
      const k = key(p);
      now.set(k, (now.has(k) && now.get(k) !== null ? now.get(k) : '') + text);
    },
    remove(p) {
      let k;
      try { k = key(p); } catch { return; }
      now.delete(k);
    },
    list(p) {
      let k;
      try { k = key(p); } catch { return []; }
      const prefix = k === '' ? '' : `${k}/`;
      const seen = new Map();
      for (const f of now.keys()) {
        if (!f.startsWith(prefix)) continue;
        const rest = f.slice(prefix.length);
        const slash = rest.indexOf('/');
        const name = slash === -1 ? rest : rest.slice(0, slash);
        if (name && !seen.has(name)) seen.set(name, slash !== -1);
      }
      return [...seen].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([name, dir]) => ({ name, dir }));
    },
    removeDir() { /* directories are implied; nothing to do */ },

    /** Load more contents, as the host fetches them. Not counted as changes. */
    load(more) {
      for (const [p, text] of Object.entries(more)) {
        const k = key(p);
        original.set(k, text);
        now.set(k, text);
      }
    },

    /**
     * What a run changed, as { path: text } with null for a file removed.
     * A file written back with the text it started with is not a change.
     */
    changes() {
      const out = {};
      for (const [k, v] of now) if (original.get(k) !== v) out[k] = v;
      for (const k of original.keys()) if (!now.has(k)) out[k] = null;
      return Object.fromEntries(Object.entries(out).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
    },
  };
  return store;
}
