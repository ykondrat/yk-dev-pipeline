'use strict';

const { kv, outputsLine } = require('../render');

const specLine = (spec, c) => {
  const bits = [];

  if (spec.userStories) bits.push(`${c.bold(spec.userStories)} user stories`);
  if (spec.coreFeatures) {
    bits.push(`${c.bold(spec.coreFeatures)} core features`);
  }
  if (spec.openQuestions) {
    bits.push(`${c.yellow(spec.openQuestions)} open questions`);
  }

  return bits.length ? kv('Spec', bits.join(c.gray(' · ')), c) : null;
};

// ps: phases.brainstorm state ; ctx: { c, artifacts }
module.exports = (ps, { c, artifacts }) => {
  const spec = (artifacts && artifacts.spec) || {};
  const lines = [specLine(spec, c), outputsLine(ps.outputs, c)];

  return { lines: lines.filter(Boolean) };
};
