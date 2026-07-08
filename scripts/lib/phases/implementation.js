'use strict';

const { kv, outputsLine } = require('../render');

const gate = (v, c) => {
  if (v == null) return null;
  if (/pass|✅|true/i.test(String(v))) return c.green('✅ pass');
  if (/fail|❌|false/i.test(String(v))) return c.red('❌ fail');

  return c.dim(String(v));
};

module.exports = (ps, { c }) => {
  const lines = [];
  const done = Array.isArray(ps.completed_tasks)
    ? ps.completed_tasks.length
    : ps.last_completed_task;

  if (done != null) lines.push(kv('Tasks', `${c.green('✔')} ${c.bold(done)} completed`, c));

  const gates = [];
  const q = gate(ps.quality_gate_results, c);

  if (q) gates.push(`quality ${q}`);

  const s = gate(ps.security_gate_results, c);

  if (s) gates.push(`security ${s}`);
  if (gates.length) lines.push(kv('Gates', gates.join(c.gray(' · ')), c));
  if (ps.tdd_tests_written) lines.push(kv('TDD', `${ps.tdd_tests_written} tests written`, c));

  const deviations = ps.deviations || ps.plan_deviations;

  if (Array.isArray(deviations) && deviations.length) {
    lines.push(kv('Deviations', `${c.yellow(deviations.length)} from plan`, c));
  }

  if (Array.isArray(ps.finding_outcomes) && ps.finding_outcomes.length) {
    const by = ps.finding_outcomes.reduce((acc, f) => {
      const k = f && f.status ? f.status : 'unknown';

      acc[k] = (acc[k] || 0) + 1;

      return acc;
    }, {});

    const parts = Object.entries(by).map(([k, v]) => `${v} ${k}`);

    lines.push(kv('Fixes', parts.join(c.gray(' · ')), c));
  }

  if (ps.tech_stack && typeof ps.tech_stack === 'object') {
    const chips = Object.values(ps.tech_stack)
      .slice(0, 6)
      .map((v) => c.dim(v))
      .join(c.gray(' · '));

    if (chips) lines.push(kv('Stack', chips, c));
  }

  if (Array.isArray(ps.outputs) && ps.outputs.length) {
    lines.push(kv('Files', `${c.bold(ps.outputs.length)} changed`, c));
  }

  return { lines: lines.filter(Boolean) };
};
