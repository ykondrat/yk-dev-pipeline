'use strict';

const { kv, outputsLine, truncate, bar } = require('../render');

module.exports = (ps, { c, artifacts }) => {
  const lines = [];

  if (ps.test_runner) lines.push(kv('Runner', c.dim(ps.test_runner), c));

  const tc = ps.test_counts || {};

  if (tc.passing != null || tc.failing != null) {
    const pass = c.green(`${tc.passing != null ? tc.passing : 0} passing`);
    const fail = (tc.failing ? c.red : c.gray)(`${tc.failing != null ? tc.failing : 0} failing`);
    const cats = ['unit', 'integration', 'e2e', 'security', 'performance']
      .filter((k) => tc[k] != null)
      .map((k) => `${k} ${tc[k]}`);
    let line = `${pass} ${c.gray('·')} ${fail}`;

    if (cats.length) line += `   ${c.gray('(' + cats.join(' · ') + ')')}`;

    lines.push(kv('Tests', line, c));
  }

  const cov = ps.coverage || {};

  if (cov.lines != null) lines.push(kv('Coverage', `${bar(cov.lines, { c, target: 80 })}${c.gray('  lines')}`, c));
  if (cov.branches != null) lines.push(kv('', `${bar(cov.branches, { c, target: 80 })}${c.gray('  branches')}`, c));

  const qm = ps.quality_metrics || {};
  const qbits = [];

  if (qm.mutation_score != null) qbits.push(`mutation ${qm.mutation_score}%`);
  if (qm.assertion_density != null) qbits.push(`assertions ${qm.assertion_density}/test`);
  if (qm.property_tests != null) qbits.push(`${qm.property_tests} property tests`);
  if (qbits.length) lines.push(kv('Quality', qbits.join(c.gray(' · ')), c));

  if (ps.production_bugs_found) {
    lines.push(kv('Bugs', `🐞 ${c.red(ps.production_bugs_found)} production bugs`, c));
  }

  const report = (artifacts && artifacts.testReport) || {};

  if (Array.isArray(report.failingTests) && report.failingTests.length) {
    report.failingTests.slice(0, 3).forEach((t) => {
      lines.push(`      ${c.red('✗')} ${c.dim(truncate(t, 58))}`);
    });
  }
  if (report.flakyCount) lines.push(kv('Flaky', `${c.yellow(report.flakyCount)} quarantined`, c));

  lines.push(outputsLine(ps.outputs, c));

  if (ps.status === 'blocked') {
    lines.push(kv('Next', `${c.red('↩')}  back to implementation (test-fix mode)`, c));
  }

  return { lines: lines.filter(Boolean) };
};
