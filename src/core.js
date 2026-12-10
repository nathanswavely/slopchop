// SlopChop as a library: `import { … } from 'slopchop/core'`.
//
// The CLI is one way to run SlopChop. This is the other: the same functions,
// for a program that holds a project's files some other way. Give a Project a
// file store (files.js), run what you need, and read back what changed:
//
//   const files = memoryFiles({ '.slopchop.json': config, 'content/about.md': text });
//   const project = loadProject({ files });
//   const { ok, gate } = check(project);
//   …
//   files.changes();   // { 'copy/ledger.json': '…', 'content/about.md': '…' }
//
// Nothing here reaches for the disk, a network or git unless the store it is
// given does. Model calls (triage, suggest) take a key from the caller's
// environment, as the CLI's do; the PR comment helpers take a GitHub client.
//
// Everything exported here is the supported surface. Other modules in src/
// are internal and may move.

import { load, sync, gate, passes, stats } from './ledger.js';

export { diskFiles, memoryFiles } from './files.js';
export { loadProject, projectFrom, CONFIG_NAME, LANGUAGES } from './config.js';
export {
  load, save, sync, merge, stats, gate, passes, decide, setReplacement, promote, demote,
  STATUSES, CHOOSABLE, DECIDED, EXCLUDED,
} from './ledger.js';
export { extractEntries, idFor } from './extract/index.js';
export { writeback, previewLines, restoreDrafts, isApplied } from './writeback.js';
export { renderReport, badge, badgeSvg, writeReport } from './report.js';
export {
  buildDisclosure, writeDisclosure, previewDisclosure, readBlock, writeBlock, disclosureOf, problemsOf,
} from './disclosure.js';
export { slopId } from './slop.js';
export {
  renderVerdict, summaryBody, planComments, publish, apiClient, pullDiff,
  commentableLines, splitUnifiedDiff,
} from './github.js';

/**
 * What `slopchop check` decides, without the printing: the ledger as
 * committed against the ledger the source implies now.
 * Returns { ok, gate, stats, ledger } where `ledger` is the fresh one.
 * A project with no ledger yet has nothing on record, so every string is new.
 */
export function check(project) {
  const onRecord = load(project);
  const { ledger } = sync(project, onRecord);
  const g = gate(onRecord, ledger);
  return { ok: passes(g), gate: g, stats: stats(ledger), ledger };
}
