#!/usr/bin/env bun

import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';

const root = resolve(import.meta.dir, '..');

function git(args: string[]) {
  const result = spawnSync('git', args, { cwd: root, encoding: 'utf8' });
  if (result.status !== 0) {
    throw new Error((result.stderr || result.stdout || 'git command failed').trim());
  }
  return result.stdout;
}

function worktreePaths() {
  return git(['status', '--porcelain', '--untracked-files=all'])
    .split('\n')
    .map((line) => line.trimEnd())
    .filter(Boolean)
    .map((line) => line.slice(3).trimEnd());
}

function testSummary(output: string) {
  return output
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => /^(\d+ pass|\d+ fail|\d+ expect\(\) calls|Ran \d+ tests?)/.test(line));
}

function finalOutput(output: string) {
  const lines = output.trim().split('\n').filter(Boolean);
  return lines.slice(-14);
}

const revisionBefore = git(['rev-parse', 'HEAD']).trimEnd();
const branch = git(['branch', '--show-current']).trimEnd() || '(detached HEAD)';
const pathsBefore = worktreePaths();
const startedAt = new Date();
const run = spawnSync('bun', ['test'], {
  cwd: root,
  encoding: 'utf8',
  timeout: 120_000,
  maxBuffer: 10 * 1024 * 1024,
});
const finishedAt = new Date();
const output = `${run.stdout ?? ''}${run.stderr ? `\n${run.stderr}` : ''}`.trim();
const revisionAfter = git(['rev-parse', 'HEAD']).trimEnd();
const revisionStable = revisionBefore === revisionAfter;
const passed = run.status === 0 && revisionStable;
const status = run.error
  ? `not completed: ${run.error.message}`
  : run.signal
    ? `interrupted by ${run.signal}`
    : `exit ${run.status ?? 'unknown'}`;
const reportPath = join(tmpdir(), `supper-pr-evidence-${revisionBefore.slice(0, 12)}.md`);

if (relative(root, reportPath) === '' || !relative(root, reportPath).startsWith('..')) {
  throw new Error('report path must be outside the repository');
}

const summary = testSummary(output);
const details = summary.length
  ? summary.map((line) => `- ${line}`).join('\n')
  : '- Bun did not print a recognized test summary.';
const tail = finalOutput(output);
const report = [
  '# Supper PR evidence',
  '',
  `- Commit: \`${revisionBefore}\``,
  `- Branch: \`${branch}\``,
  `- Working tree at start: ${pathsBefore.length ? 'changed' : 'clean'}`,
  ...pathsBefore.map((path) => `  - \`${path}\``),
  `- Command: \`bun test\` (${status})`,
  `- Started: ${startedAt.toISOString()}`,
  `- Finished: ${finishedAt.toISOString()}`,
  `- Commit unchanged during run: ${revisionStable ? 'yes' : 'no'}`,
  '',
  '## Test summary',
  '',
  details,
  '',
  '## Captured output',
  '',
  '```text',
  ...(tail.length ? tail : ['(no test output)']),
  '```',
  '',
  'Tests ran against this checkout, including any working-tree changes listed above.',
  '',
].join('\n');

writeFileSync(reportPath, report);
console.log(`Evidence report: ${reportPath}`);
console.log(`Revision: ${revisionBefore}`);
console.log(`bun test: ${status}`);
console.log(
  `Working tree at start: ${pathsBefore.length ? `${pathsBefore.length} changed path(s)` : 'clean'}`,
);
if (run.error) console.error(run.error.message);
if (run.status !== 0 && output) console.error(output);
process.exitCode = passed ? 0 : 1;
