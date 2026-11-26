'use strict';

const {
  kv,
  outputsLine,
  truncate,
  severityChips,
  verdictBadge,
} = require('../render');

const TOP_FINDINGS_LIMIT = 3;
const FINDING_TITLE_MAX_CHARS = 52;

const topFindingLines = (review, c) => {
  if (!Array.isArray(review.findings) || !review.findings.length) return [];
  const rows = review.findings.slice(0, TOP_FINDINGS_LIMIT).map((finding) => {
    const title = c.dim(truncate(finding.title, FINDING_TITLE_MAX_CHARS));

    return `      ${c.gray(finding.id)}  ${finding.severity}  ${title}`;
  });

  return [`  ${c.gray('Top findings')}`, ...rows];
};

const fixPlanLine = (fixPlan, c) =>
  fixPlan.fixes ? kv('Fix plan', `${c.bold(fixPlan.fixes)} tasks`, c) : null;

const docImpactLine = (ps, c) => {
  if (!Array.isArray(ps.doc_impacts) || !ps.doc_impacts.length) return null;

  return kv('Doc impact', `${ps.doc_impacts.length} items`, c);
};

const nextLine = (ps, c) => {
  if (ps.status !== 'blocked') return null;

  return kv('Next', `${c.red('↩')}  back to implementation (fix mode)`, c);
};

module.exports = (ps, { c, artifacts }) => {
  const review = (artifacts && artifacts.review) || {};
  const fixPlan = (artifacts && artifacts.fixPlan) || {};
  const lines = [
    kv('Findings', severityChips(ps.findings_counts, c), c),
    ...topFindingLines(review, c),
    fixPlanLine(fixPlan, c),
    docImpactLine(ps, c),
    outputsLine(ps.outputs, c),
    nextLine(ps, c),
  ];

  return {
    headSuffix: verdictBadge(ps.verdict, c),
    lines: lines.filter(Boolean),
  };
};
