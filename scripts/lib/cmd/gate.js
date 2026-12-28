'use strict';

// devpipe gate fast|final — run the quality gate and print only what matters.
//
//   fast  : type check + tests related to the changed files (per batch)
//   final : type check + build + lint + full test suite + audit (audit only
//           if package.json or a lockfile changed) — once, at the end of the
//           phase
//
//   --record <phase>  append the result to phases.<phase>.gate_results in
//                     pipeline-state.json
//   --dry-run         print the commands without running them
//
// Output: one JSON line {gate, ok, steps:[{name, cmd, code, ms, failure[]}]}.
// A passing step has no output lines; a failing one has at most ~20 lines
// that explain it. Exit 0 when every step passes, 1 otherwise.
//
// With nothing to run, final fails (no check ran, so nothing is proven) and
// fast passes but is not recorded: an empty run is never evidence.

const fs = require('node:fs');
const path = require('node:path');
const {
  SOURCE_FILE_RE,
  SH_TIMEOUT_MS,
  MS_PER_MINUTE,
  UsageError,
  sh,
  changedFiles,
  failureLines,
  readJson,
  emit,
  emitFailure,
  isoNow,
} = require('../cli-util');
const { detect } = require('./stack');
const { findStateFile } = require('../state');
const { check } = require('./state');

const GATES = ['fast', 'final'];
const MAX_GATE_HISTORY = 10;
const DEP_FILES = [
  'package.json',
  'package-lock.json',
  'pnpm-lock.yaml',
  'yarn.lock',
  'bun.lock',
  'bun.lockb',
];
const AUDITED_LOCKFILES = ['package-lock.json', 'pnpm-lock.yaml', 'yarn.lock'];
const EXEC_PREFIXES = new Map([
  ['pnpm', 'pnpm exec'],
  ['yarn', 'yarn'],
  ['bun', 'bunx'],
]);
const DEFAULT_EXEC_PREFIX = 'npx --no-install';
const AUDIT_COMMANDS = new Map([
  ['pnpm', 'pnpm audit --audit-level high'],
  ['yarn', 'yarn npm audit --severity high'],
]);
const DEFAULT_AUDIT_COMMAND = 'npm audit --audit-level=high';
const TIMEOUT_FAILURE =
  `timed out after ${SH_TIMEOUT_MS / MS_PER_MINUTE} minutes`;
const EMPTY_GATE_NOTE =
  'nothing to run (no type check, no test runner or no changed source files)';
const USAGE = 'usage: devpipe gate fast|final [--record <phase>] [--dry-run]';

const runScript = (pm, name) =>
  pm === 'npm' ? `npm run ${name} --silent` : `${pm} run ${name}`;

const execPrefix = (pm) => EXEC_PREFIXES.get(pm) || DEFAULT_EXEC_PREFIX;

const quote = (file) => `'${file.replace(/'/g, `'\\''`)}'`;

const typecheckStep = (stack) => {
  const pm = stack.package_manager;
  if (stack.scripts.typecheck) {
    return { name: 'types', cmd: runScript(pm, stack.scripts.typecheck) };
  }
  if (stack.typescript && fs.existsSync('tsconfig.json')) {
    return { name: 'types', cmd: `${execPrefix(pm)} tsc --noEmit` };
  }
  return null;
};

const relatedTestsStep = (stack, files) => {
  const isSource = (file) => SOURCE_FILE_RE.test(file) && fs.existsSync(file);
  const sources = files.filter(isSource);
  if (!sources.length) return null;
  const list = sources.map(quote).join(' ');
  const runner = `${execPrefix(stack.package_manager)} ${stack.test_runner}`;
  if (stack.test_runner === 'vitest') {
    const cmd = `${runner} related --run --passWithNoTests ${list}`;
    return { name: 'related-tests', cmd };
  }
  if (stack.test_runner === 'jest') {
    const cmd = `${runner} --findRelatedTests ${list} --passWithNoTests`;
    return { name: 'related-tests', cmd };
  }
  if (stack.scripts.test) {
    return { name: 'tests', cmd: runScript(stack.package_manager, 'test') };
  }
  return null;
};

const auditStep = (pm) => ({
  name: 'audit',
  cmd: AUDIT_COMMANDS.get(pm) || DEFAULT_AUDIT_COMMAND,
});

const needsAudit = (files) => {
  const hasLockfile = AUDITED_LOCKFILES.some((file) => fs.existsSync(file));
  const isDepChange = (file) => DEP_FILES.includes(path.basename(file));
  return hasLockfile && files.some(isDepChange);
};

const finalSteps = (stack, files) => {
  const pm = stack.package_manager;
  const scriptSteps = ['build', 'lint']
    .filter((name) => stack.scripts[name])
    .map((name) => ({ name, cmd: runScript(pm, name) }));
  const testSteps = stack.scripts.test
    ? [{ name: 'tests', cmd: runScript(pm, 'test') }]
    : [];
  const auditSteps = needsAudit(files) ? [auditStep(pm)] : [];
  return [...scriptSteps, ...testSteps, ...auditSteps];
};

const plan = (gate, stack, files) => {
  const gateSteps =
    gate === 'fast'
      ? [relatedTestsStep(stack, files)]
      : finalSteps(stack, files);
  return [typecheckStep(stack), ...gateSteps].filter(Boolean);
};

const gateEntry = (result) => ({
  gate: result.gate,
  exit_code: result.ok ? 0 : 1,
  commands: result.steps.map((step) => step.cmd),
  summary: result.steps.length
    ? result.steps
        .map((step) => `${step.name}:${step.code === 0 ? 'pass' : 'FAIL'}`)
        .join(' ')
    : EMPTY_GATE_NOTE,
  ran_at: isoNow(),
});

// Returns the human-readable outcome that is reported as `recorded`.
const record = (phase, result) => {
  if (result.ok && !result.steps.length) return 'nothing ran — not recorded';
  const file = findStateFile(process.cwd());
  const state = file ? readJson(file) : null;
  if (!state || !state.phases || !state.phases[phase]) {
    return 'no state entry for that phase — not recorded';
  }
  const phaseState = state.phases[phase];
  const history = [...(phaseState.gate_results || []), gateEntry(result)];
  const phases = { ...state.phases };
  phases[phase] = {
    ...phaseState,
    gate_results: history.slice(-MAX_GATE_HISTORY),
  };
  const updated = { ...state, phases };
  if (check(updated).length) return 'state would be invalid — not recorded';
  fs.writeFileSync(file, JSON.stringify(updated, null, 2) + '\n');
  return 'recorded';
};

const runStep = (step) => {
  const startedAtMs = Date.now();
  const res = sh(step.cmd);
  const elapsedMs = Date.now() - startedAtMs;
  const out = { name: step.name, cmd: step.cmd, code: res.code, ms: elapsedMs };
  if (res.code !== 0) {
    out.failure = res.timedOut ? [TIMEOUT_FAILURE] : failureLines(res.out);
  }
  return out;
};

const buildResult = (gate, files, steps) => {
  const results = steps.map(runStep);
  const hasEvidence = steps.length > 0 || gate === 'fast';
  return {
    gate,
    ok: hasEvidence && results.every((step) => step.code === 0),
    changed_files: files.length,
    steps: results,
    ...(steps.length ? {} : { note: EMPTY_GATE_NOTE }),
  };
};

// Runs every step of a gate; {ok: false, error} when there is no stack.
const runGate = (gate) => {
  const stack = detect();
  if (!stack.ok) return { gate, ok: false, error: stack.error };
  const files = changedFiles();
  return buildResult(gate, files, plan(gate, stack, files));
};

const dryRun = (gate) => {
  const stack = detect();
  if (!stack.ok) {
    emitFailure({ gate, ok: false, error: stack.error });
    return;
  }
  const files = changedFiles();
  const steps = plan(gate, stack, files);
  emit({ gate, dry_run: true, changed_files: files.length, steps });
};

const run = (args) => {
  const gate = args._[0];
  if (!GATES.includes(gate)) throw new UsageError(USAGE);
  if (args.flags['dry-run']) {
    dryRun(gate);
    return;
  }
  const result = runGate(gate);
  if (result.error) {
    emitFailure(result);
    return;
  }
  const phase = args.flags.record;
  const recorded = phase ? record(String(phase), result) : undefined;
  emit({ ...result, recorded });
  if (!result.ok) process.exitCode = 1;
};

module.exports = { run, runGate };
