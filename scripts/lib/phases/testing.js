'use strict';

const { kv, outputsLine, truncate, bar, isNil } = require('../render');

const COVERAGE_TARGET_PCT = 80;
const FAILING_TESTS_LIMIT = 3;
const FAILING_TEST_MAX_CHARS = 58;
const TEST_CATEGORIES = [
  'unit',
  'integration',
  'e2e',
  'security',
  'performance',
];

const countOrZero = (value) => (isNil(value) ? 0 : value);

const categoriesSuffix = (counts, c) => {
  const categories = TEST_CATEGORIES.filter((k) => !isNil(counts[k])).map(
    (key) => `${key} ${counts[key]}`,
  );
  if (!categories.length) return '';

  return `   ${c.gray('(' + categories.join(' · ') + ')')}`;
};

const testsLine = (ps, c) => {
  const counts = ps.test_counts || {};
  if (isNil(counts.passing) && isNil(counts.failing)) return null;
  const pass = c.green(`${countOrZero(counts.passing)} passing`);
  const failPaint = counts.failing ? c.red : c.gray;
  const fail = failPaint(`${countOrZero(counts.failing)} failing`);
  const line = `${pass} ${c.gray('·')} ${fail}${categoriesSuffix(counts, c)}`;

  return kv('Tests', line, c);
};

const coverageBar = (pct, suffix, c) =>
  `${bar(pct, { c, target: COVERAGE_TARGET_PCT })}${c.gray(suffix)}`;

const coverageLines = (ps, c) => {
  const coverage = ps.coverage || {};
  const lines = [];

  if (!isNil(coverage.lines)) {
    lines.push(kv('Coverage', coverageBar(coverage.lines, '  lines', c), c));
  }
  if (!isNil(coverage.branches)) {
    lines.push(kv('', coverageBar(coverage.branches, '  branches', c), c));
  }

  return lines;
};

const qualityLine = (ps, c) => {
  const metrics = ps.quality_metrics || {};
  const bits = [];

  if (!isNil(metrics.mutation_score)) {
    bits.push(`mutation ${metrics.mutation_score}%`);
  }
  if (!isNil(metrics.assertion_density)) {
    bits.push(`assertions ${metrics.assertion_density}/test`);
  }
  if (!isNil(metrics.property_tests)) {
    bits.push(`${metrics.property_tests} property tests`);
  }

  return bits.length ? kv('Quality', bits.join(c.gray(' · ')), c) : null;
};

const bugsLine = (ps, c) => {
  if (!ps.production_bugs_found) return null;

  const count = c.red(ps.production_bugs_found);

  return kv('Bugs', `🐞 ${count} production bugs`, c);
};

const reportLines = (report, c) => {
  const failing = Array.isArray(report.failingTests) ? report.failingTests : [];
  const lines = failing.slice(0, FAILING_TESTS_LIMIT).map((test) => {
    const name = c.dim(truncate(test, FAILING_TEST_MAX_CHARS));

    return `      ${c.red('✗')} ${name}`;
  });

  if (report.flakyCount) {
    lines.push(kv('Flaky', `${c.yellow(report.flakyCount)} quarantined`, c));
  }

  return lines;
};

const nextLine = (ps, c) => {
  if (ps.status !== 'blocked') return null;
  const target = 'back to implementation (test-fix mode)';

  return kv('Next', `${c.red('↩')}  ${target}`, c);
};

module.exports = (ps, { c, artifacts }) => {
  const report = (artifacts && artifacts.testReport) || {};
  const runner = ps.test_runner ? kv('Runner', c.dim(ps.test_runner), c) : null;
  const lines = [
    runner,
    testsLine(ps, c),
    ...coverageLines(ps, c),
    qualityLine(ps, c),
    bugsLine(ps, c),
    ...reportLines(report, c),
    outputsLine(ps.outputs, c),
    nextLine(ps, c),
  ];

  return { lines: lines.filter(Boolean) };
};
