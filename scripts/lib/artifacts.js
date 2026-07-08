'use strict';

// Best-effort, defensive parsers for the phase artifact markdown files.
// Each parser guards against missing/odd input and returns a partial object.
// Artifacts are an ENHANCEMENT; pipeline-state.json is the reliable base.

const fs = require('node:fs');
const path = require('node:path');

const readArtifact = (baseDir, rel) => {
  if (!rel) return null;
  try {
    return fs.readFileSync(path.resolve(baseDir, rel), 'utf8');
  } catch {
    return null;
  }
};

const countMatches = (text, re) => (String(text || '').match(re) || []).length;

// Capture the body of a `## Heading` section until the next `## ` heading.
const sectionBody = (text, titleRe) => {
  const lines = String(text || '').split('\n');
  let capturing = false;
  const out = [];

  for (const line of lines) {
    if (/^##\s/.test(line)) {
      if (capturing) break;
      if (titleRe.test(line)) capturing = true;
      continue;
    }
    if (capturing) out.push(line);
  }

  return out.join('\n');
};

const parseSpec = (text) => {
  if (!text) return {};

  return {
    userStories: countMatches(sectionBody(text, /^##\s+User Stories/i), /^\s*[-*]\s+/gm) || null,
    coreFeatures: countMatches(sectionBody(text, /^##\s+Core Features/i), /^###\s+/gm) || null,
    openQuestions: countMatches(sectionBody(text, /^##\s+Open Questions/i), /^\s*[-*]\s+/gm) || null,
  };
};

const parseInvestigation = (text) => {
  if (!text) return {};
  const conf = (String(text).match(/confidence[^\n:]*[:\-]?\s*(high|medium|low)/i) || [])[1];
  // Hypothesis-evidence matrix rows: table data rows in a "Hypothes*" section.
  const hypBody = sectionBody(text, /Hypothes/i) || text;
  const hyp = countMatches(hypBody, /^\|(?!\s*[-:| ]+\|)(?!\s*Hypothesis)/gim);
  const affected = countMatches(
    sectionBody(text, /^##\s+Affected/i),
    /^\|(?!\s*[-:| ]+\|)(?!\s*File)/gim,
  );

  return {
    confidence: conf ? conf.toLowerCase() : null,
    hypotheses: hyp || null,
    affectedAreas: affected || null,
  };
};

const parsePlan = (text) => {
  if (!text) return {};

  return {
    tasks: countMatches(text, /^###\s+Task\s+\d+/gm) || null,
    risks: countMatches(sectionBody(text, /^##\s+Risk/i), /^\s*[-*]\s+/gm) || null,
    batches: countMatches(text, /^\s*[-*]\s+\*\*Batch/gim) || null,
  };
};

const parseReview = (text) => {
  if (!text) return {};

  const findings = [];
  const re = /^###\s+\[([A-Za-z]+-\d+)\]\s+(.+?)\s+—\s+(.+)$/gm;
  let m;

  while ((m = re.exec(text)) !== null) {
    findings.push({ id: m[1], severity: m[2].trim(), title: m[3].trim() });
  }
  return { findings };
};

const parseFixPlan = (text) =>
  text ? { fixes: countMatches(text, /^###\s+Fix\s+\d+/gm) || null } : {};

const parseTestReport = (text) => {
  if (!text) return {};

  const failing = [];
  const re = /^###\s+FAIL:\s+(.+)$/gm;
  let m;

  while ((m = re.exec(text)) !== null) failing.push(m[1].trim());

  const flakyBody = sectionBody(text, /Flaky/i);
  const flakyCount = countMatches(flakyBody, /^\s*[-*]\s+|^###\s+/gm) || null;

  return { failingTests: failing, flakyCount };
};

const parseDocReport = (text) => {
  if (!text) return {};

  const undocumented =
    countMatches(sectionBody(text, /Undocumented/i), /^\s*[-*]\s+/gm) || null;
  const cmdBody = sectionBody(text, /Command/i);
  const cmdPass = countMatches(cmdBody, /✓|✅|passed/gi) || null;
  const cmdFail = countMatches(cmdBody, /✗|❌|failed/gi) || null;

  return { undocumented, cmdPass, cmdFail };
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
