'use strict';

const { kv, outputsLine } = require('../render');

// ps: phases.brainstorm state ; ctx: { c, artifacts }
module.exports = (ps, { c, artifacts }) => {
  const lines = [];
  const a = (artifacts && artifacts.spec) || {};
  const bits = [];

  if (a.userStories) bits.push(`${c.bold(a.userStories)} user stories`);
  if (a.coreFeatures) bits.push(`${c.bold(a.coreFeatures)} core features`);
  if (a.openQuestions) bits.push(`${c.yellow(a.openQuestions)} open questions`);
  if (bits.length) lines.push(kv('Spec', bits.join(c.gray(' · ')), c));

  lines.push(outputsLine(ps.outputs, c));

  return { lines: lines.filter(Boolean) };
};