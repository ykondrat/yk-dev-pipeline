'use strict';

const { kv, outputsLine } = require('../render');

module.exports = (ps, { c, artifacts }) => {
  const lines = [];
  const a = (artifacts && artifacts.plan) || {};
  const tasks = ps.task_count != null ? ps.task_count : a.tasks;
  const bits = [];

  if (tasks != null) bits.push(`${c.bold(tasks)} tasks`);
  if (ps.phase_count != null) bits.push(`${ps.phase_count} phases`);
  if (a.batches) bits.push(`${a.batches} batches`);
  if (bits.length) lines.push(kv('Plan', bits.join(c.gray(' · ')), c));
  if (a.risks) lines.push(kv('Risks', `${c.yellow(a.risks)} noted`, c));

  lines.push(outputsLine(ps.outputs, c));

  return { lines: lines.filter(Boolean) };
};