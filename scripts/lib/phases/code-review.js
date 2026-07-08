'use strict';

const { kv, outputsLine, truncate, severityChips, verdictBadge } = require('../render');

module.exports = (ps, { c, artifacts }) => {
  const lines = [];

  lines.push(kv('Findings', severityChips(ps.findings_counts, c), c));

  const review = (artifacts && artifacts.review) || {};

  if (Array.isArray(review.findings) && review.findings.length) {
    lines.push(`  ${c.gray('Top findings')}`);
    review.findings.slice(0, 3).forEach((f) => {
      lines.push(`      ${c.gray(f.id)}  ${f.severity}  ${c.dim(truncate(f.title, 52))}`);
    });
  }

  const fixPlan = (artifacts && artifacts.fixPlan) || {};

  if (fixPlan.fixes) lines.push(kv('Fix plan', `${c.bold(fixPlan.fixes)} tasks`, c));

  if (Array.isArray(ps.doc_impacts) && ps.doc_impacts.length) {
    lines.push(kv('Doc impact', `${ps.doc_impacts.length} items`, c));
  }

  lines.push(outputsLine(ps.outputs, c));

  if (ps.status === 'blocked') {
    lines.push(kv('Next', `${c.red('↩')}  back to implementation (fix mode)`, c));
  }

  return { headSuffix: verdictBadge(ps.verdict, c), lines: lines.filter(Boolean) };
};