'use strict';

const { kv, outputsLine, bar } = require('../render');

module.exports = (ps, { c, artifacts }) => {
  const lines = [];

  const dc = ps.doc_coverage || {};

  if (dc.overall != null) {
    const pct = parseInt(String(dc.overall), 10);

    if (Number.isFinite(pct)) lines.push(kv('Coverage', `${bar(pct, { c, target: 90 })}${c.gray('  public API')}`, c));
  }

  const catBits = ['public_exports', 'endpoints', 'env_vars', 'error_types']
    .filter((k) => dc[k] != null)
    .map((k) => `${k.replace(/_/g, ' ')} ${dc[k]}`);

  if (catBits.length) lines.push(kv('', c.gray(catBits.join(' · ')), c));
  if (ps.adrs_generated != null) lines.push(kv('ADRs', `${c.bold(ps.adrs_generated)} generated`, c));
  if (ps.mode) lines.push(kv('Mode', c.dim(ps.mode), c));

  const report = (artifacts && artifacts.docReport) || {};

  if (report.undocumented) lines.push(kv('Undocumented', `${c.yellow(report.undocumented)} items`, c));
  if (report.cmdPass || report.cmdFail) {
    const parts = [];

    if (report.cmdPass) parts.push(c.green(`${report.cmdPass} ✓`));
    if (report.cmdFail) parts.push(c.red(`${report.cmdFail} ✗`));

    lines.push(kv('Commands', parts.join(c.gray(' · ')), c));
  }

  lines.push(outputsLine(ps.outputs, c));

  return { lines: lines.filter(Boolean) };
};