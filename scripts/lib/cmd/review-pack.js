'use strict';

// devpipe review-pack [--base ref] [--since-review] — everything a reviewer
// reads first, in one file: scope, risk tier, check results, commits and the
// full diff, untracked files included.
//
//   --base <ref>     override the base (see review-scope)
//   --since-review   re-review: only the diff of files changed after review.md
//                    was written
//
// The final gate runs here, unless implementation or testing already recorded
// a passing one and nothing changed since. The pack goes to a private temp
// directory, never into the project.
//   → {ok, pack, lines, base, risk, reasons[], totals, files, checks}

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { git, readJson, emit, emitFailure } = require('../cli-util');
const { findStateFile } = require('../state');
const { resolveScope } = require('./review-scope');
const { runGate } = require('./gate');

const REVIEW_FILE = 'review.md';
const PACK_FILE = 'review-pack.md';
const GATE = 'final';
const EVIDENCE_PHASES = ['testing', 'implementation'];
const MS_PER_SECOND = 1000;
const MAX_COMMITS = 30;
// Generated files are listed, but their diff is noise.
const GENERATED_RE = new RegExp(
  '(^|/)(package-lock\\.json|pnpm-lock\\.yaml|yarn\\.lock|bun\\.lockb?)$' +
    '|\\.min\\.js$',
);

// A deleted file has no mtime of its own: its directory changed instead.
const changedAtMs = (file) => {
  let target = file;
  while (!fs.existsSync(target)) target = path.dirname(target);
  return fs.statSync(target).mtimeMs;
};

const lastFinalGate = () => {
  const stateFile = findStateFile(process.cwd());
  const phases = ((stateFile && readJson(stateFile)) || {}).phases || {};
  const entries = EVIDENCE_PHASES.flatMap(
    (phase) => (phases[phase] || {}).gate_results || [],
  ).filter((entry) => entry.gate === GATE && entry.ran_at);
  const byTime = (a, b) => Date.parse(b.ran_at) - Date.parse(a.ran_at);
  return entries.sort(byTime)[0] || null;
};

// Evidence counts only when it is newer than every change and than HEAD.
const reusableGate = (files) => {
  const entry = lastFinalGate();
  if (!entry || entry.exit_code !== 0) return null;
  const ranAtMs = Date.parse(entry.ran_at);
  const headSeconds = Number(git(['log', '-1', '--format=%ct']) || 0);
  if (headSeconds * MS_PER_SECOND > ranAtMs) return null;
  const isOlder = (file) => changedAtMs(file.abs) < ranAtMs;
  return files.every(isOlder) ? entry : null;
};

const collectChecks = (files) => {
  const entry = reusableGate(files);
  if (entry) {
    const { ran_at: ranAt, summary } = entry;
    return { ok: true, reused: true, ran_at: ranAt, summary };
  }
  const { ok, error, note, steps = [] } = runGate(GATE);
  return { ok, reused: false, error, note, steps };
};

const checkLines = (checks) => {
  if (checks.reused) {
    return [`Passed at ${checks.ran_at}, no change since: ${checks.summary}`];
  }
  const reason = checks.error || checks.note;
  if (reason) return [`Nothing ran: ${reason}`];
  return checks.steps.flatMap((step) => [
    `- ${step.name}: ${step.code === 0 ? 'pass' : 'FAIL'} (${step.cmd})`,
    ...(step.failure || []).map((line) => `    ${line}`),
  ]);
};

const untrackedDiff = (file) => {
  const text = fs.readFileSync(file.abs, 'utf8');
  if (text.includes('\0')) return '(new binary file)';
  const body = text.split('\n').map((line) => `+${line}`);
  return ['(new file)', ...body].join('\n');
};

const trackedDiff = (file, base) => {
  const names = [file.from, file.path].filter(Boolean);
  const specs = names.map((name) => `:(top,literal)${name}`);
  const args = ['diff', '--no-ext-diff', '--no-color', '-M', base, '--'];
  return git([...args, ...specs]);
};

const diffSection = (file, base) => {
  if (GENERATED_RE.test(file.path)) {
    return `## ${file.path}\n\n(generated file, diff left out)\n`;
  }
  const diff = file.untracked ? untrackedDiff(file) : trackedDiff(file, base);
  const shown = diff === null ? '(git diff failed: read the file)' : diff;
  return `## ${file.path}\n\n${shown}\n`;
};

const fileLine = (file) =>
  `- ${file.path} (+${file.added} -${file.deleted})` +
  (file.untracked ? ' new' : '');

const renderPack = (scope, shown, checks) => {
  const { base, risk, reasons, files, ignored } = scope;
  const range = `${base}..HEAD`;
  const commits = git(['log', '--oneline', `-${MAX_COMMITS}`, range]);
  const shownNote =
    shown.length === files.length
      ? 'all changed files'
      : `${shown.length} of ${files.length} files changed after ${REVIEW_FILE}`;
  return [
    '# Review pack',
    '',
    `- Base: ${base} (${scope.base_source})`,
    `- Risk: ${risk}${reasons.length ? ` (${reasons.join('; ')})` : ''}`,
    `- Diff below: ${shownNote}`,
    `- Pipeline artifacts left out: ${ignored.join(', ') || 'none'}`,
    '',
    '# Checks',
    '',
    ...checkLines(checks),
    '',
    '# Commits',
    '',
    commits || 'none (uncommitted work only)',
    '',
    '# Files',
    '',
    ...files.map(fileLine),
    '',
    '# Diff',
    '',
    ...shown.map((file) => diffSection(file, base)),
  ].join('\n');
};

const changedSinceReview = (files) => {
  if (!fs.existsSync(REVIEW_FILE)) return files;
  const reviewedAtMs = fs.statSync(REVIEW_FILE).mtimeMs;
  return files.filter((file) => changedAtMs(file.abs) > reviewedAtMs);
};

const run = (args) => {
  const scope = resolveScope(args.flags.base);
  if (!scope) {
    emitFailure({ ok: false, error: 'NOT_A_GIT_REPO' });
    return;
  }
  const isRereview = Boolean(args.flags['since-review']);
  const shown = isRereview ? changedSinceReview(scope.files) : scope.files;
  const checks = collectChecks(scope.files);
  const text = renderPack(scope, shown, checks);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'devpipe-review-'));
  const pack = path.join(dir, PACK_FILE);
  fs.writeFileSync(pack, text);
  emit({
    ok: true,
    pack,
    lines: text.split('\n').length,
    base: scope.base,
    risk: scope.risk,
    reasons: scope.reasons,
    totals: scope.totals,
    files: shown.map((file) => file.path),
    checks,
  });
};

module.exports = { run };
