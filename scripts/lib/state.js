'use strict';

// Locate and load pipeline-state.json. Never throws.

const fs = require('node:fs');
const path = require('node:path');

// Walk up from startDir looking for the nearest pipeline-state.json.
const findStateFile = (startDir) => {
  let dir = path.resolve(startDir || process.cwd());
  for (let i = 0; i < 40; i++) {
    const candidate = path.join(dir, 'pipeline-state.json');
    try {
      if (fs.existsSync(candidate)) return candidate;
    } catch {
      /* ignore */
    }
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return null;
};

const loadState = (file) => {
  if (!file) return null;
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
};

module.exports = { findStateFile, loadState };