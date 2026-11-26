'use strict';

// Locate and load pipeline-state.json. Never throws.

const fs = require('node:fs');
const path = require('node:path');

const STATE_FILE_NAME = 'pipeline-state.json';
const MAX_PARENT_DIRS = 40;

// Walk up from startDir looking for the nearest pipeline-state.json. Stops at
// the enclosing git repository root, so an unrelated state file in a parent or
// home directory is never picked up.
const findStateFile = (startDir) => {
  let dir = path.resolve(startDir || process.cwd());
  for (let depth = 0; depth < MAX_PARENT_DIRS; depth++) {
    const candidate = path.join(dir, STATE_FILE_NAME);
    if (fs.existsSync(candidate)) return candidate;
    const isRepoRoot = fs.existsSync(path.join(dir, '.git'));
    const parent = path.dirname(dir);
    if (isRepoRoot || parent === dir) break;
    dir = parent;
  }
  return null;
};

// Returns null when there is no file, or it is unreadable or not valid JSON.
const loadState = (file) => {
  if (!file) return null;
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    return null;
  }
};

module.exports = { findStateFile, loadState };