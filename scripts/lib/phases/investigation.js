'use strict';

const { kv, outputsLine, truncate } = require('../render');

module.exports = (ps, { c, artifacts }) => {
  const lines = [];
  const a = (artifacts && artifacts.investigation) || {};

  if (ps.issue_type) lines.push(kv('Issue', c.magenta(ps.issue_type), c));
  if (ps.root_cause) lines.push(kv('Cause', truncate(ps.root_cause, 64), c));

  const bits = [];

  if (a.confidence) bits.push(`confidence ${c.bold(a.confidence)}`);
  if (a.hypotheses) bits.push(`${a.hypotheses} hypotheses`);
  if (a.affectedAreas) bits.push(`${a.affectedAreas} affected areas`);
  if (bits.length) lines.push(kv('Analysis', bits.join(c.gray(' · ')), c));

  lines.push(outputsLine(ps.outputs, c));

  return { lines: lines.filter(Boolean) };
};