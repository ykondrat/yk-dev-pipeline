'use strict';

// devpipe review-scope — what a reviewer should look at, without working it
// out by hand. Finds the base (merge-base with the default branch; never
// assumes origin/main), then lists every change against it INCLUDING
// uncommitted and untracked work (the pipeline never commits).
// The pipeline's own artifacts (spec, plan, reports, state) are not code under
// review: they go to `ignored` and don't count towards totals or risk.
//   --base <ref>   override the base
//   → {base, base_source, files:[{path, added, deleted, untracked?}],
//      ignored[], totals, risk, reasons[]}

const fs = require('node:fs');
const path = require('node:path');
const { git, emit, emitFailure } = require('../cli-util');

const RISKY_PATH_RE = new RegExp(
  '(auth|login|session|token|password|secret|crypto|permission|acl|' +
    'payment|billing|migrat|schema\\.prisma|\\.sql$|security|middleware|' +
    'sanitiz|upload)',
  'i',
);
// Written by the phase agents at the project root (see commands/reset.md).
// review-*.md, findings.json and fix-plan.md come from versions up to 3.3.0.
const PIPELINE_ARTIFACTS = new Set([
  'pipeline-state.json',
  'spec.md',
  'plan.md',
  'review.md',
  'review-security.md',
  'review-quality.md',
  'review-compliance.md',
  'findings.json',
  'fix-plan.md',
  'fix-test-plan.md',
  'test-report.md',
  'doc-report.md',
]);
const PIPELINE_PATH_RE = new RegExp(
  '^(\\.pipeline-archive/|graphify-out/|' +
    'docs/plans/\\d{4}-\\d{2}-\\d{2}-.+-(design|plan|investigation)\\.md$)',
);
const FALLBACK_BASES = ['origin/main', 'origin/master', 'main', 'master'];
const DEVELOP_BRANCH = 'develop';
const HEAD_ONLY_SOURCE =
  'HEAD (on the default branch — reviewing uncommitted work only)';
const HIGH_RISK_LINES = 500;
const MEDIUM_RISK_LINES = 150;
const MEDIUM_RISK_FILES = 10;
const MAX_LISTED_RISKY_PATHS = 5;
const BINARY_STAT = '-';

const findBase = (override) => {
  if (override) return { base: override, source: 'flag' };
  const originHead = git([
    'symbolic-ref',
    '--quiet',
    '--short',
    'refs/remotes/origin/HEAD',
  ]);
  const candidates = [originHead, ...FALLBACK_BASES, DEVELOP_BRANCH];
  const current = git(['rev-parse', '--abbrev-ref', 'HEAD']);
  for (const ref of candidates.filter(Boolean)) {
    if (ref === current) continue;
    const mergeBase = git(['merge-base', 'HEAD', ref]);
    if (mergeBase) return { base: mergeBase, source: `merge-base with ${ref}` };
  }
  return { base: 'HEAD', source: HEAD_ONLY_SOURCE };
};

// NUL-separated output keeps unusual file names intact.
const gitFields = (args) => (git(args) || '').split('\0');

const toCount = (stat) => (stat === BINARY_STAT ? 0 : Number(stat));

// `git diff --numstat -z`: "added\tdeleted\tpath", or for a rename
// "added\tdeleted\t" followed by the old and the new path. Paths are relative
// to the repository root.
const trackedFiles = (base) => {
  const root = git(['rev-parse', '--show-toplevel']);
  const fields = gitFields(['diff', '--numstat', '-z', base]);
  const files = [];
  let index = 0;
  while (index < fields.length && fields[index]) {
    const [added, deleted, name] = fields[index].split('\t');
    const isRename = !name;
    const newName = isRename ? fields[index + 2] : name;
    files.push({
      path: newName,
      abs: path.join(root, newName),
      ...(isRename ? { from: fields[index + 1] } : {}),
      added: toCount(added),
      deleted: toCount(deleted),
    });
    index += isRename ? 3 : 1;
  }
  return files;
};

// Returns 0 for a file that cannot be read as text (binary or unreadable).
const countLines = (file) => {
  try {
    return fs.readFileSync(file, 'utf8').split('\n').length;
  } catch (error) {
    return 0;
  }
};

const untrackedFiles = () =>
  gitFields(['ls-files', '--others', '--exclude-standard', '-z'])
    .filter(Boolean)
    .map((file) => ({
      path: file,
      abs: path.resolve(file),
      added: countLines(file),
      deleted: 0,
      untracked: true,
    }));

const isPipelineArtifact = (file) =>
  PIPELINE_ARTIFACTS.has(file.path) || PIPELINE_PATH_RE.test(file.path);

const sumOf = (files, field) => files.reduce((n, file) => n + file[field], 0);

const totalsOf = (files) => ({
  files: files.length,
  added: sumOf(files, 'added'),
  deleted: sumOf(files, 'deleted'),
});

const riskLevel = (riskyCount, changedLines, fileCount) => {
  if (riskyCount || changedLines > HIGH_RISK_LINES) return 'high';
  const isMedium =
    changedLines > MEDIUM_RISK_LINES || fileCount > MEDIUM_RISK_FILES;
  return isMedium ? 'medium' : 'low';
};

const assessRisk = (files) => {
  const changedLines = sumOf(files, 'added') + sumOf(files, 'deleted');
  const risky = files
    .map((file) => file.path)
    .filter((filePath) => RISKY_PATH_RE.test(filePath));
  const reasons = [];
  if (risky.length) {
    const listed = risky.slice(0, MAX_LISTED_RISKY_PATHS).join(', ');
    reasons.push(`touches sensitive paths: ${listed}`);
  }
  if (changedLines > HIGH_RISK_LINES) {
    reasons.push(`${changedLines} lines changed`);
  }
  const risk = riskLevel(risky.length, changedLines, files.length);
  return { risk, reasons };
};

// Returns null outside a git repository. Files carry `abs` for internal use.
const resolveScope = (baseOverride) => {
  if (git(['rev-parse', '--is-inside-work-tree']) !== 'true') return null;
  const { base, source } = findBase(baseOverride);
  const changed = [...trackedFiles(base), ...untrackedFiles()];
  const files = changed.filter((file) => !isPipelineArtifact(file));
  const ignored = changed.filter(isPipelineArtifact).map((file) => file.path);
  const { risk, reasons } = assessRisk(files);
  return {
    base,
    base_source: source,
    files,
    ignored,
    totals: totalsOf(files),
    risk,
    reasons,
  };
};

const run = (args) => {
  const scope = resolveScope(args.flags.base);
  if (!scope) {
    emitFailure({ ok: false, error: 'NOT_A_GIT_REPO' });
    return;
  }
  const files = scope.files.map(({ abs, ...file }) => file);
  emit({ ok: true, ...scope, files });
};

module.exports = { run, resolveScope };
