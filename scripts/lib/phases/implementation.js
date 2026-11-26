'use strict';

const { kv, isNil } = require('../render');

const STACK_CHIPS_LIMIT = 6;

const gate = (value, c) => {
  if (isNil(value)) return null;
  if (/pass|✅|true/i.test(String(value))) return c.green('✅ pass');
  if (/fail|❌|false/i.test(String(value))) return c.red('❌ fail');

  return c.dim(String(value));
};

const tasksLine = (ps, c) => {
  const done = Array.isArray(ps.completed_tasks)
    ? ps.completed_tasks.length
    : ps.last_completed_task;
  if (isNil(done)) return null;

  return kv('Tasks', `${c.green('✔')} ${c.bold(done)} completed`, c);
};

const gatesLine = (ps, c) => {
  const quality = gate(ps.quality_gate_results, c);
  const security = gate(ps.security_gate_results, c);
  const gates = [];

  if (quality) gates.push(`quality ${quality}`);
  if (security) gates.push(`security ${security}`);

  return gates.length ? kv('Gates', gates.join(c.gray(' · ')), c) : null;
};

const tddLine = (ps, c) => {
  if (!ps.tdd_tests_written) return null;

  return kv('TDD', `${ps.tdd_tests_written} tests written`, c);
};

const deviationsLine = (ps, c) => {
  const deviations = ps.deviations || ps.plan_deviations;
  if (!Array.isArray(deviations) || !deviations.length) return null;

  return kv('Deviations', `${c.yellow(deviations.length)} from plan`, c);
};

const countByStatus = (outcomes) => {
  const counts = {};

  for (const outcome of outcomes) {
    const status = outcome && outcome.status ? outcome.status : 'unknown';
    counts[status] = (counts[status] || 0) + 1;
  }

  return counts;
};

const fixesLine = (ps, c) => {
  const outcomes = ps.finding_outcomes;
  if (!Array.isArray(outcomes) || !outcomes.length) return null;
  const counts = countByStatus(outcomes);
  const parts = Object.keys(counts).map(
    (status) => `${counts[status]} ${status}`,
  );

  return kv('Fixes', parts.join(c.gray(' · ')), c);
};

const stackLine = (ps, c) => {
  if (!ps.tech_stack || typeof ps.tech_stack !== 'object') return null;
  const chips = Object.values(ps.tech_stack)
    .slice(0, STACK_CHIPS_LIMIT)
    .map((value) => c.dim(value))
    .join(c.gray(' · '));

  return chips ? kv('Stack', chips, c) : null;
};

const filesLine = (ps, c) => {
  if (!Array.isArray(ps.outputs) || !ps.outputs.length) return null;

  return kv('Files', `${c.bold(ps.outputs.length)} changed`, c);
};

module.exports = (ps, { c }) => {
  const lines = [
    tasksLine(ps, c),
    gatesLine(ps, c),
    tddLine(ps, c),
    deviationsLine(ps, c),
    fixesLine(ps, c),
    stackLine(ps, c),
    filesLine(ps, c),
  ];

  return { lines: lines.filter(Boolean) };
};
