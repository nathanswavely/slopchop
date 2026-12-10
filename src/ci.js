// What the PR comment needs from a working tree and an Actions runner:
// where the project sits in the repository, the diff against a base, and
// the pull request the run is for. github.js plans and posts the comments
// and needs none of this; a host without a checkout gets the same from the
// GitHub API (pullDiff) and from its own webhook.

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { commentableLines, splitUnifiedDiff } from './github.js';

/** The project root relative to the repository root, posix, '' at the top. */
export function repoPrefix(root) {
  let top = null;
  try {
    top = execFileSync('git', ['rev-parse', '--show-toplevel'], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch { top = process.env.GITHUB_WORKSPACE || root; }
  const rel = path.relative(path.resolve(top), path.resolve(root));
  return rel.split(path.sep).join('/');
}

/** Commentable lines per repo path, from `git diff` against `base`. */
export function localDiff(root, base) {
  const git = (...args) => execFileSync('git', ['-c', 'core.quotepath=false', ...args], { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  const mergeBase = git('merge-base', base, 'HEAD').trim();
  const files = splitUnifiedDiff(git('diff', '--no-color', '--no-ext-diff', '-U3', mergeBase, '--'));
  return new Map(Object.entries(files).map(([f, p]) => [f, commentableLines(p)]));
}


/** The pull request this workflow run is for, from the event payload. */
export function pullFromEvent(eventPath = process.env.GITHUB_EVENT_PATH) {
  if (!eventPath || !fs.existsSync(eventPath)) return null;
  const ev = JSON.parse(fs.readFileSync(eventPath, 'utf8'));
  const pr = ev.pull_request;
  return pr ? { number: pr.number, sha: pr.head.sha } : null;
}
