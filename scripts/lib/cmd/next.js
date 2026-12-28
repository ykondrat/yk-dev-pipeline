'use strict';

// devpipe next — decide the next pipeline action from pipeline-state.json,
// replacing the orchestrator's prerequisite and continuation tables.
//   → {action, phase?, mode?, reason, missing?, escalate?}
// action: start | invoke | resume | relay | done | end | fix-loop-cap

const fs = require('node:fs');
const path = require('node:path');
const { findStateFile } = require('../state');
const { readJson, emit } = require('../cli-util');
const { PHASES, FIX_LOOPS } = require('./state');

// From fix round FIX_CAP implementation escalates; beyond it, findings are
// parked instead of looping again.
const FIX_CAP = 3;
const ESCALATION_MODEL = 'opus';
const DONE_STATUSES = ['completed', 'skipped'];
const ENTRY_PHASES = ['brainstorm', 'investigation'];

const fileExists = (dir, name) => fs.existsSync(path.join(dir, name));

const statusOf = (ctx, phase) =>
  (ctx.phases[phase] && ctx.phases[phase].status) || 'pending';

const buildContext = (state, dir) => {
  const hasSelection = state.selected_phases && state.selected_phases.length;
  const selected = hasSelection ? state.selected_phases : PHASES;
  return { phases: state.phases || {}, selected, dir };
};

const terminalAction = (state) => {
  if (state.current_phase === 'complete') {
    return { action: 'done', reason: 'pipeline marked complete' };
  }
  const investigation = (state.phases || {}).investigation;
  if (investigation && investigation.outcome === 'no-fix') {
    const reason = 'investigation concluded no-fix — nothing to plan';
    return { action: 'end', reason };
  }
  return null;
};

const rerunAction = (loop) => ({
  action: 'invoke',
  phase: loop.phase,
  mode: 'rerun',
  reason:
    `${loop.phase} is blocked but ${loop.file} is missing — ` +
    `re-run ${loop.phase} to produce it`,
  missing: [loop.file],
});

const capAction = (loop, round) => ({
  action: 'fix-loop-cap',
  phase: 'implementation',
  mode: loop.mode,
  reason:
    `${loop.phase} blocked for the ${round}th time — park the open ` +
    'findings with reasons, or re-investigate the diagnosis',
  fix_round: round,
});

const fixAction = (loop, round, action) => {
  const shouldEscalate = round >= FIX_CAP;
  const escalate = { model: ESCALATION_MODEL, why: `fix round ${round}` };
  return {
    action,
    phase: 'implementation',
    mode: loop.mode,
    reason:
      `${loop.phase} is blocked → implementation in ${loop.mode} mode ` +
      `(round ${round})`,
    fix_round: round,
    ...(shouldEscalate ? { escalate } : {}),
    then: loop.phase,
  };
};

const fixLoopAction = (ctx) => {
  const isBlocked = (item) => statusOf(ctx, item.phase) === 'blocked';
  const loop = FIX_LOOPS.find(isBlocked);
  if (!loop) return null;
  if (!fileExists(ctx.dir, loop.file)) return rerunAction(loop);
  const recordedRound = ctx.phases[loop.phase].fix_round || 0;
  // Implementation already works on the recorded round: it isn't a new one.
  if (statusOf(ctx, 'implementation') === 'in-progress') {
    return fixAction(loop, Math.max(1, recordedRound), 'resume');
  }
  const round = recordedRound + 1;
  if (round > FIX_CAP) return capAction(loop, round);
  return fixAction(loop, round, 'invoke');
};

const resumeAction = (ctx) => {
  const active = PHASES.find((phase) => statusOf(ctx, phase) === 'in-progress');
  if (!active) return null;
  return {
    action: 'resume',
    phase: active,
    mode: active === 'implementation' ? 'resume' : undefined,
    reason: `${active} is in progress`,
  };
};

// `state` reopens a blocked phase as pending once implementation is done with
// the fix; it runs again whether or not it is in selected_phases.
const recheckAction = (ctx) => {
  const isReopened = ({ phase }) =>
    statusOf(ctx, phase) === 'pending' &&
    Boolean((ctx.phases[phase] || {}).fix_round);
  const loop = FIX_LOOPS.find(isReopened);
  if (!loop) return null;
  const round = ctx.phases[loop.phase].fix_round;
  return {
    action: 'invoke',
    phase: loop.phase,
    mode: 'rerun',
    reason: `fix round ${round} is done — run ${loop.phase} again`,
  };
};

const isShortPath = (ctx) =>
  ENTRY_PHASES.every((phase) => !ctx.selected.includes(phase));

const planningMissing = (ctx) => {
  if (isShortPath(ctx)) return [];
  const missing = [];
  if (!fileExists(ctx.dir, 'spec.md')) missing.push('spec.md');
  const hasEntryRun = ENTRY_PHASES.some(
    (phase) => statusOf(ctx, phase) === 'completed',
  );
  if (!hasEntryRun) missing.push('completed brainstorm or investigation');
  return missing;
};

const missingPrerequisites = (ctx, phase) => {
  if (phase === 'planning') return planningMissing(ctx);
  const needsPlan = phase === 'implementation';
  if (needsPlan && !fileExists(ctx.dir, 'plan.md')) return ['plan.md'];
  return [];
};

const shortPathAction = () => ({
  action: 'invoke',
  phase: 'planning',
  mode: 'short-path',
  reason: 'short path — planning writes spec.md from the request',
});

const isPending = (ctx, phase) =>
  ctx.selected.includes(phase) && !DONE_STATUSES.includes(statusOf(ctx, phase));

const nextPhaseAction = (ctx) => {
  const next = PHASES.find((phase) => isPending(ctx, phase));
  if (!next) {
    const reason = 'every selected phase is completed or skipped';
    return { action: 'done', reason };
  }
  const isShortPlanning = next === 'planning' && isShortPath(ctx);
  if (isShortPlanning && !fileExists(ctx.dir, 'spec.md')) {
    return shortPathAction();
  }
  const missing = missingPrerequisites(ctx, next);
  return {
    action: 'invoke',
    phase: next,
    mode: next === 'implementation' ? 'fresh' : undefined,
    reason: missing.length
      ? `prerequisites missing for ${next}`
      : 'next pending phase in selected_phases',
    ...(missing.length ? { missing } : {}),
  };
};

const decide = (state, dir) => {
  const terminal = terminalAction(state);
  if (terminal) return terminal;
  const ctx = buildContext(state, dir);
  return (
    fixLoopAction(ctx) ||
    resumeAction(ctx) ||
    recheckAction(ctx) ||
    nextPhaseAction(ctx)
  );
};

const run = () => {
  const file = findStateFile(process.cwd());
  const state = file ? readJson(file) : null;
  if (!state) {
    const reason = 'no pipeline-state.json — start a new run';
    emit({ action: 'start', reason });
    return;
  }
  emit(decide(state, path.dirname(file)));
};

module.exports = { run, decide };
