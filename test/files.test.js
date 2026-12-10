// The file store seam: the same run against disk and against memory, and a
// whole sync, decide, apply and report on a project that never touches disk.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { memoryFiles } from '../src/files.js';
import { loadProject } from '../src/config.js';
import { sync, load, save, decide } from '../src/ledger.js';
import { writeback } from '../src/writeback.js';
import { writeReport } from '../src/report.js';
import { idFor } from '../src/extract/index.js';
import { withProject } from './helpers.js';

const DRAFT = 'A paragraph a model wrote about the product.';
const config = JSON.stringify({ include: ['content/**/*.md'], exclude: [] });

test('a memory store lists, reads and writes, and reports what changed', () => {
  const files = memoryFiles({ 'a/b.md': 'one', 'a/c/d.md': 'two', 'e.md': null });
  assert.deepEqual(files.list('.'), [{ name: 'a', dir: true }, { name: 'e.md', dir: false }]);
  assert.deepEqual(files.list('a'), [{ name: 'b.md', dir: false }, { name: 'c', dir: true }]);
  assert.deepEqual(files.list('missing'), []);
  assert.equal(files.exists('a/c'), true);
  assert.equal(files.isFile('a/c'), false);
  assert.equal(files.read('/repo/a/b.md'), 'one');
  assert.throws(() => files.read('nope.md'), { code: 'ENOENT' });
  assert.throws(() => files.read('e.md'), { code: 'NOT_LOADED' });
  assert.throws(() => files.write('../outside.md', 'x'), { code: 'OUTSIDE' });

  files.write('a/b.md', 'one');           // unchanged: not a change
  files.write('a/new.md', 'three');
  files.remove('a/c/d.md');
  files.load({ 'e.md': 'loaded' });       // fetched: not a change
  assert.equal(files.read('e.md'), 'loaded');
  assert.deepEqual(files.changes(), { 'a/c/d.md': null, 'a/new.md': 'three' });
});

test('a project held in memory syncs, applies a rewrite and reports, all as changes', () => {
  const files = memoryFiles({
    '.slopchop.json': config,
    'content/about.md': `# About\n\n${DRAFT}\n`,
    'content/skip.txt': 'not in scope',
    'node_modules/x/README.md': 'never walked',
  });
  const project = loadProject({ files });
  assert.equal(project.files, files);
  assert.deepEqual(project.sourceFiles(), [{ file: 'content/about.md', lang: 'md' }]);

  const { ledger } = sync(project, load(project));
  const entry = ledger.entries.find((e) => e.text === DRAFT);
  assert.ok(entry);
  decide(entry, { status: 'rewritten', replacement: 'I wrote this one.', kind: 'written' });

  const r = writeback(project, ledger, { apply: true });
  assert.equal(r.entries, 1);
  assert.deepEqual(r.blocked, []);
  save(project, ledger);
  writeReport(project, ledger);

  const changes = files.changes();
  assert.deepEqual(Object.keys(changes),
    ['content/about.md', 'copy/REPORT.md', 'copy/badge.json', 'copy/badge.svg', 'copy/ledger.json']);
  assert.equal(changes['content/about.md'], '# About\n\nI wrote this one.\n');
  const saved = JSON.parse(changes['copy/ledger.json']);
  const after = saved.entries.find((e) => e.id === idFor('I wrote this one.'));
  assert.equal(after.status, 'human');
  assert.equal(after.previous_ai_text, DRAFT);
});

test('only paths in scope need loading; the rest can stay unloaded', () => {
  const files = memoryFiles({
    '.slopchop.json': config,
    'content/about.md': null,
    'src/huge.bin': null,
  });
  const project = loadProject({ files });
  const scope = project.sourceFiles().map((s) => s.file);
  assert.deepEqual(scope, ['content/about.md']);
  files.load({ 'content/about.md': `${DRAFT}\n` });
  const { ledger } = sync(project, load(project));
  assert.equal(ledger.entries.length, 1);
  assert.deepEqual(files.changes(), {});
});

test('disk and memory give the same ledger for the same files', async () => {
  const tree = {
    'content/about.md': `# About\n\n${DRAFT}\n\n- one item\n- two items\n`,
    'content/deep/more.md': 'Another paragraph, somewhere further down the tree.\n',
  };
  const fromDisk = await withProject(tree, (project) => sync(project, load(project)).ledger,
    { include: ['content/**/*.md'] });
  const project = loadProject({ files: memoryFiles({ '.slopchop.json': config, ...tree }) });
  assert.deepEqual(sync(project, load(project)).ledger, fromDisk);
});

test('the core reaches project files only through the store', () => {
  // These modules run against whatever store the project carries, so none
  // may reach for the disk itself. The CLI, the local server's own assets,
  // the bookmarklet bundler, the CI helpers and config discovery
  // (walking up from cwd) are local by nature.
  const src = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src');
  const local = new Set(['files.js', 'cli.js', 'serve.js', 'bundle.js', 'ci.js', 'config.js']);
  const offenders = [];
  const visit = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const abs = path.join(dir, e.name);
      if (e.isDirectory()) { if (e.name !== 'vendor') visit(abs); continue; }
      if (!e.name.endsWith('.js') || local.has(e.name)) continue;
      if (/from 'node:(fs|child_process)'/.test(fs.readFileSync(abs, 'utf8'))) offenders.push(path.relative(src, abs));
    }
  };
  visit(src);
  assert.deepEqual(offenders, []);
});

test('slopchop/core is importable by name and checks a project in memory', async () => {
  const core = await import('slopchop/core');
  const files = core.memoryFiles({ '.slopchop.json': config, 'content/about.md': `${DRAFT}\n` });
  const project = core.loadProject({ files });

  // No ledger on record: the string is new, and the check fails on it.
  const first = core.check(project);
  assert.equal(first.ok, false);
  assert.deepEqual(first.gate.unledgered.map((e) => e.text), [DRAFT]);

  // Decided and saved: the check passes, and the only change is the ledger.
  core.decide(first.ledger.entries[0], { status: 'ai-fine' });
  core.save(project, first.ledger);
  assert.equal(core.check(project).ok, true);
  assert.deepEqual(Object.keys(files.changes()), ['copy/ledger.json']);
});
