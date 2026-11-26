'use strict';

// devpipe findings merge [files…] [--min-confidence 80] [--out findings.json]
// Merges the machine-readable findings of the parallel reviewers. Each review
// file carries one fenced block:
//
//   ```json findings
//   [{"id":"SEC-1","severity":"critical","category":"security",
//     "file":"src/a.ts","line":42,"title":"…","confidence":90}]
//   ```
//
// Duplicates (same file + line + category) collapse into one, keeping the
// highest severity and confidence and listing every source. Findings below
// --min-confidence (default 80) are dropped and counted. Default inputs:
// review-security.md, review-quality.md, review-compliance.md.

const fs = require('node:fs');
const { UsageError, readText, emit } = require('../cli-util');

const SEVERITY = ['nitpick', 'minor', 'major', 'critical'];
const DEFAULT_MIN_CONFIDENCE = 80;
const DEFAULT_INPUTS = [
  'review-security.md',
  'review-quality.md',
  'review-compliance.md',
];
const FINDINGS_BLOCK_RE = /```json\s+findings\s*\n([\s\S]*?)```/;
const USAGE =
  'usage: devpipe findings merge [files…] [--min-confidence 80] [--out file]';

const rank = (severity) =>
  Math.max(0, SEVERITY.indexOf(String(severity || '').toLowerCase()));

// Returns null when the text has no findings block; throws on invalid JSON.
const extract = (text) => {
  const match = text && text.match(FINDINGS_BLOCK_RE);
  if (!match) return null;
  return JSON.parse(match[1]);
};

const noFindings = (file, problem) => ({ file, findings: null, problem });

const loadFindings = (file) => {
  const text = readText(file);
  if (!text) return noFindings(file, `${file}: missing`);
  let list = null;
  try {
    list = extract(text);
  } catch (error) {
    const reason = `findings block is not valid JSON (${error.message})`;
    return noFindings(file, `${file}: ${reason}`);
  }
  if (!Array.isArray(list)) {
    return noFindings(file, `${file}: no \`\`\`json findings block`);
  }
  return { file, findings: list, problem: null };
};

const mergeKey = (finding) => {
  const category = String(finding.category || '').toLowerCase();
  return `${finding.file}:${finding.line}:${category}`;
};

const combine = (prev, finding, source) => {
  const isWorse = rank(finding.severity) > rank(prev.severity);
  return {
    ...prev,
    severity: isWorse ? finding.severity : prev.severity,
    confidence: Math.max(prev.confidence || 0, finding.confidence || 0),
    sources: [...prev.sources, source],
  };
};

const mergeFindings = (batches, minConfidence) => {
  const merged = new Map();
  let total = 0;
  let dropped = 0;
  for (const batch of batches) {
    for (const finding of batch.findings) {
      total += 1;
      if ((Number(finding.confidence) || 0) < minConfidence) {
        dropped += 1;
        continue;
      }
      const key = mergeKey(finding);
      const prev = merged.get(key);
      const fresh = { ...finding, sources: [batch.file] };
      merged.set(key, prev ? combine(prev, finding, batch.file) : fresh);
    }
  }
  return { findings: [...merged.values()], total, dropped };
};

const bySeverityThenConfidence = (a, b) =>
  rank(b.severity) - rank(a.severity) ||
  (b.confidence || 0) - (a.confidence || 0);

const countBySeverity = (findings) => {
  const counts = {};
  for (const severity of SEVERITY) {
    const severityRank = rank(severity);
    counts[severity] = findings.filter(
      (finding) => rank(finding.severity) === severityRank,
    ).length;
  }
  return counts;
};

const mergeReport = (inputs, minConfidence) => {
  const loaded = inputs.map(loadFindings);
  const problems = loaded.map((item) => item.problem).filter(Boolean);
  const batches = loaded.filter((item) => item.findings);
  const merged = mergeFindings(batches, minConfidence);
  const findings = merged.findings.sort(bySeverityThenConfidence);
  return {
    ok: !problems.length,
    total_in: merged.total,
    kept: findings.length,
    dropped_low_confidence: merged.dropped,
    min_confidence: minConfidence,
    counts: countBySeverity(findings),
    problems,
    findings,
  };
};

const run = (args) => {
  if (args._[0] !== 'merge') throw new UsageError(USAGE);
  const fileArgs = args._.slice(1);
  const inputs = fileArgs.length ? fileArgs : DEFAULT_INPUTS;
  const rawMin = args.flags['min-confidence'] ?? DEFAULT_MIN_CONFIDENCE;
  const result = mergeReport(inputs, Number(rawMin));
  const outFile = args.flags.out;
  if (outFile) {
    fs.writeFileSync(String(outFile), JSON.stringify(result, null, 2) + '\n');
    emit({ ...result, findings: undefined, written: outFile });
  } else {
    emit(result);
  }
  if (result.problems.length) process.exitCode = 1;
};

module.exports = { run, extract };