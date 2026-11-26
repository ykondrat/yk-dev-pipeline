'use strict';

const { kv, outputsLine, bar, isNil } = require('../render');

const DOC_COVERAGE_TARGET_PCT = 90;
const COVERAGE_CATEGORIES = [
  'public_exports',
  'endpoints',
  'env_vars',
  'error_types',
];

const coverageLine = (docCoverage, c) => {
  if (isNil(docCoverage.overall)) return null;
  const pct = parseInt(String(docCoverage.overall), 10);
  if (!Number.isFinite(pct)) return null;
  const coverageBar = bar(pct, { c, target: DOC_COVERAGE_TARGET_PCT });

  return kv('Coverage', `${coverageBar}${c.gray('  public API')}`, c);
};

const categoryLine = (docCoverage, c) => {
  const bits = COVERAGE_CATEGORIES.filter((k) => !isNil(docCoverage[k])).map(
    (key) => `${key.replace(/_/g, ' ')} ${docCoverage[key]}`,
  );

  return bits.length ? kv('', c.gray(bits.join(' · ')), c) : null;
};

const commandsLine = (report, c) => {
  if (!report.cmdPass && !report.cmdFail) return null;
  const parts = [];

  if (report.cmdPass) parts.push(c.green(`${report.cmdPass} ✓`));
  if (report.cmdFail) parts.push(c.red(`${report.cmdFail} ✗`));

  return kv('Commands', parts.join(c.gray(' · ')), c);
};

const stateLines = (ps, c) => {
  const lines = [];

  if (!isNil(ps.adrs_generated)) {
    lines.push(kv('ADRs', `${c.bold(ps.adrs_generated)} generated`, c));
  }
  if (ps.mode) lines.push(kv('Mode', c.dim(ps.mode), c));

  return lines;
};

const undocumentedLine = (report, c) => {
  if (!report.undocumented) return null;

  return kv('Undocumented', `${c.yellow(report.undocumented)} items`, c);
};

module.exports = (ps, { c, artifacts }) => {
  const docCoverage = ps.doc_coverage || {};
  const report = (artifacts && artifacts.docReport) || {};
  const lines = [
    coverageLine(docCoverage, c),
    categoryLine(docCoverage, c),
    ...stateLines(ps, c),
    undocumentedLine(report, c),
    commandsLine(report, c),
    outputsLine(ps.outputs, c),
  ];

  return { lines: lines.filter(Boolean) };
};
