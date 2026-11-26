'use strict';

// devpipe review-scope — what a reviewer should look at, without working it
// out by hand. Finds the base (merge-base with the default branch; never
// assumes origin/main), then lists every change against it INCLUDING
// uncommitted and untracked work (the pipeline never commits).
//   --base <ref>   override the base
//   → {base, base_source, files:[{path, added, deleted, untracked?}], totals,
//      risk, reasons[]}

const fs = require('node:fs');
const { git, emit, emitFailure } = require('../cli-util');

const RISKY_PATH_RE = new RegExp(
  '(auth|login|session|token|password|secret|crypto|permission|acl|' +
    'payment|billing|migrat|schema\\.prisma|\\.sql$|security|middleware|' +
    'sanitiz|upload)',
  'i',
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

const gitList = (args) => (git(args) || '').split('\n').filter(Boolean);

const toCount = (stat) => (stat === BINARY_STAT ? 0 : Number(stat));

const parseNumstatLine = (line) => {
  const parts = line.split('\t');
  return {
    path: parts[2],
    added: toCount(parts[0]),
    deleted: toCount(parts[1]),
  };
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
  gitList(['ls-files', '--others', '--exclude-standard']).map((file) => ({
    path: file,
    added: countLines(file),
    deleted: 0,
    untracked: true,
  }));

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

const run = (args) => {
  if (git(['rev-parse', '--is-inside-work-tree']) !== 'true') {
    emitFailure({ ok: false, error: 'NOT_A_GIT_REPO' });
    return;
  }
  const { base, source } = findBase(args.flags.base);
  const tracked = gitList(['diff', '--numstat', base]).map(parseNumstatLine);
  const files = [...tracked, ...untrackedFiles()];
  const { risk, reasons } = assessRisk(files);
  emit({
    ok: true,
    base,
    base_source: source,
    files,
    totals: totalsOf(files),
    risk,
    reasons,
  });
};

module.exports = { run };
