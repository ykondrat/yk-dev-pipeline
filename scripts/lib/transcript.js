'use strict';

// Read a subagent's transcript (JSON lines written by Claude Code). Shared by
// `devpipe stats` and the summary hook.

const { readText } = require('./cli-util');

// commands/quick.md puts this line in the agent's prompt.
const QUICK_RE = /^\s*Mode: quick\b/m;

// A transcript that is still being written can end in half a line: skip it.
const parseLine = (line) => {
  try {
    return JSON.parse(line);
  } catch (error) {
    return null;
  }
};

const readEntries = (file) =>
  (readText(file) || '')
    .split('\n')
    .map(parseLine)
    .filter((entry) => entry && entry.timestamp && entry.message)
    .map((entry) => ({ ...entry, at: Date.parse(entry.timestamp) }))
    .sort((a, b) => a.at - b.at);

const blocksOf = (entry) =>
  Array.isArray(entry.message.content) ? entry.message.content : [];

const promptText = (entry) => {
  const { content } = entry.message;
  if (typeof content === 'string') return content;
  return blocksOf(entry).map((block) => block.text || '').join('\n');
};

// The first entry is the prompt the agent was started with.
const isQuickRun = (entries) =>
  entries.length > 0 && QUICK_RE.test(promptText(entries[0]));

module.exports = { readEntries, blocksOf, isQuickRun };
