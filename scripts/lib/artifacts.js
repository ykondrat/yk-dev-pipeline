'use strict';

// Best-effort, defensive parsers for the phase artifact markdown files.
// Each parser guards against missing/odd input and returns a partial object.
// Artifacts are an ENHANCEMENT; pipeline-state.json is the reliable base.

const fs = require('node:fs');
const path = require('node:path');

const BULLET_RE = /^\s*[-*]\s+/gm;
const H3_RE = /^###\s+/gm;
const H2_RE = /^##\s/;
const CONFIDENCE_RE = /confidence[^\n:]*[:\-]?\s*(high|medium|low)/i;
const HYPOTHESIS_ROW_RE = /^\|(?!\s*[-:| ]+\|)(?!\s*Hypothesis)/gim;
const AFFECTED_ROW_RE = /^\|(?!\s*[-:| ]+\|)(?!\s*File)/gim;
const FINDING_RE = /^###\s+\[([A-Za-z]+-\d+)\]\s+(.+?)\s+—\s+(.+)$/gm;
const FAILING_TEST_RE = /^###\s+FAIL:\s+(.+)$/gm;
const FLAKY_ITEM_RE = /^\s*[-*]\s+|^###\s+/gm;

// Returns the file's text, or null when no path is given or the file is
// missing/unreadable — an absent artifact is normal, so it is not reported.
const readArtifact = (baseDir, rel) => {
  if (!rel) return null;
  try {
    return fs.readFileSync(path.resolve(baseDir, rel), 'utf8');
  } catch (error) {
    return null;
  }
};

const countMatches = (text, re) => (String(text || '').match(re) || []).length;

// Capture the body of a `## Heading` section until the next `## ` heading.
const sectionBody = (text, titleRe) => {
  const lines = String(text || '').split('\n');
  const body = [];
  let isCapturing = false;

  for (const line of lines) {
    if (H2_RE.test(line)) {
      if (isCapturing) break;
      if (titleRe.test(line)) isCapturing = true;
      continue;
    }
    if (isCapturing) body.push(line);
  }

  return body.join('\n');
};

const countInSection = (text, titleRe, itemRe) =>
  countMatches(sectionBody(text, titleRe), itemRe) || null;

const parseSpec = (text) => {
  if (!text) return {};

  return {
    userStories: countInSection(text, /^##\s+User Stories/i, BULLET_RE),
    coreFeatures: countInSection(text, /^##\s+Core Features/i, H3_RE),
    openQuestions: countInSection(text, /^##\s+Open Questions/i, BULLET_RE),
  };
};

const parseConfidence = (text) => {
  const confidence = (String(text).match(CONFIDENCE_RE) || [])[1];

  return confidence ? confidence.toLowerCase() : null;
};

// Hypothesis-evidence matrix rows: table data rows in a "Hypothes*" section.
const countHypotheses = (text) => {
  const hypothesisBody = sectionBody(text, /Hypothes/i) || text;

  return countMatches(hypothesisBody, HYPOTHESIS_ROW_RE) || null;
};

const parseInvestigation = (text) => {
  if (!text) return {};

  return {
    confidence: parseConfidence(text),
    hypotheses: countHypotheses(text),
    affectedAreas: countInSection(text, /^##\s+Affected/i, AFFECTED_ROW_RE),
  };
};

const parsePlan = (text) => {
  if (!text) return {};

  return {
    tasks: countMatches(text, /^###\s+Task\s+\d+/gm) || null,
    risks: countInSection(text, /^##\s+Risk/i, BULLET_RE),
    batches: countMatches(text, /^\s*[-*]\s+(?:\*\*)?Batch/gim) || null,
  };
};

const toFinding = (match) => ({
  id: match[1],
  severity: match[2].trim(),
  title: match[3].trim(),
});

const parseReview = (text) => {
  if (!text) return {};

  return { findings: Array.from(text.matchAll(FINDING_RE), toFinding) };
};

const parseFixPlan = (text) =>
  text ? { fixes: countMatches(text, /^###\s+Fix\s+\d+/gm) || null } : {};

const parseTestReport = (text) => {
  if (!text) return {};
  const failingTests = Array.from(
    text.matchAll(FAILING_TEST_RE),
    (match) => match[1].trim(),
  );
  const flakyCount = countInSection(text, /Flaky/i, FLAKY_ITEM_RE);

  return { failingTests, flakyCount };
};

const parseDocReport = (text) => {
  if (!text) return {};
  const commandBody = sectionBody(text, /Command/i);

  return {
    undocumented: countInSection(text, /Undocumented/i, BULLET_RE),
    cmdPass: countMatches(commandBody, /✓|✅|passed/gi) || null,
    cmdFail: countMatches(commandBody, /✗|❌|failed/gi) || null,
  };
};

module.exports = {
  readArtifact,
  parseSpec,
  parseInvestigation,
  parsePlan,
  parseReview,
  parseFixPlan,
  parseTestReport,
  parseDocReport,
};
