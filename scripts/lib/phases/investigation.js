'use strict';

const { kv, outputsLine, truncate } = require('../render');

const ROOT_CAUSE_MAX_CHARS = 64;

const analysisLine = (analysis, c) => {
  const bits = [];

  if (analysis.confidence) {
    bits.push(`confidence ${c.bold(analysis.confidence)}`);
  }
  if (analysis.hypotheses) bits.push(`${analysis.hypotheses} hypotheses`);
  if (analysis.affectedAreas) {
    bits.push(`${analysis.affectedAreas} affected areas`);
  }

  return bits.length ? kv('Analysis', bits.join(c.gray(' · ')), c) : null;
};

module.exports = (ps, { c, artifacts }) => {
  const analysis = (artifacts && artifacts.investigation) || {};
  const lines = [];

  if (ps.issue_type) lines.push(kv('Issue', c.magenta(ps.issue_type), c));
  if (ps.root_cause) {
    lines.push(kv('Cause', truncate(ps.root_cause, ROOT_CAUSE_MAX_CHARS), c));
  }
  lines.push(analysisLine(analysis, c), outputsLine(ps.outputs, c));

  return { lines: lines.filter(Boolean) };
};
