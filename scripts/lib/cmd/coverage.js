'use strict';

// devpipe coverage [--threshold 80] [--file coverage/coverage-summary.json]
//                  [--limit 20]
// Reads an istanbul json-summary (vitest/jest `--coverage
// --coverage.reporter=json-summary`) and returns the totals plus only the files
// below the threshold, worst first.

const path = require('node:path');
const { readJson, emit, emitFailure } = require('../cli-util');

const DEFAULT_SUMMARY_FILE = 'coverage/coverage-summary.json';
const DEFAULT_THRESHOLD_PCT = 80;
const DEFAULT_FILE_LIMIT = 20;
const FULL_PCT = 100;
const NO_PCT = 0;
const TOTAL_KEY = 'total';
const TOTAL_METRICS = ['lines', 'statements', 'functions', 'branches'];

const pct = (metric) =>
  metric && typeof metric.pct === 'number' ? metric.pct : null;

const totals = (data) => {
  const total = {};
  for (const metric of TOTAL_METRICS) total[metric] = pct(data.total[metric]);
  return total;
};

const isBelow = (row, thresholdPct) =>
  (row.lines ?? FULL_PCT) < thresholdPct ||
  (row.branches ?? FULL_PCT) < thresholdPct;

const filesBelow = (data, thresholdPct) => {
  const root = process.cwd() + path.sep;
  const relative = (file) =>
    file.startsWith(root) ? file.slice(root.length) : file;
  return Object.keys(data)
    .filter((key) => key !== TOTAL_KEY)
    .map((file) => ({
      file: relative(file),
      lines: pct(data[file].lines),
      branches: pct(data[file].branches),
    }))
    .filter((row) => isBelow(row, thresholdPct))
    .sort((a, b) => (a.lines ?? NO_PCT) - (b.lines ?? NO_PCT));
};

const run = (args) => {
  const file = path.resolve(String(args.flags.file || DEFAULT_SUMMARY_FILE));
  const data = readJson(file);
  if (!data || !data.total) {
    const hint = 'run tests with the json-summary coverage reporter';
    emitFailure({ ok: false, error: 'NO_COVERAGE_SUMMARY', file, hint });
    return;
  }
  const threshold = Number(args.flags.threshold || DEFAULT_THRESHOLD_PCT);
  const limit = Number(args.flags.limit || DEFAULT_FILE_LIMIT);
  const total = totals(data);
  const below = filesBelow(data, threshold);
  emit({
    ok: true,
    threshold,
    total,
    meets_threshold: (total.lines ?? NO_PCT) >= threshold,
    below_threshold: below.length,
    files: below.slice(0, limit),
  });
};

module.exports = { run };
