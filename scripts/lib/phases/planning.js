'use strict';

const { kv, outputsLine, isNil } = require('../render');

const planLine = (ps, plan, c) => {
  const tasks = isNil(ps.task_count) ? plan.tasks : ps.task_count;
  const bits = [];

  if (!isNil(tasks)) bits.push(`${c.bold(tasks)} tasks`);
  if (!isNil(ps.phase_count)) bits.push(`${ps.phase_count} phases`);
  if (plan.batches) bits.push(`${plan.batches} batches`);

  return bits.length ? kv('Plan', bits.join(c.gray(' · ')), c) : null;
};

const risksLine = (plan, c) =>
  plan.risks ? kv('Risks', `${c.yellow(plan.risks)} noted`, c) : null;

module.exports = (ps, { c, artifacts }) => {
  const plan = (artifacts && artifacts.plan) || {};
  const lines = [
    planLine(ps, plan, c),
    risksLine(plan, c),
    outputsLine(ps.outputs, c),
  ];

  return { lines: lines.filter(Boolean) };
};
