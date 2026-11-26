#!/usr/bin/env node
'use strict';

// PreToolUse hook (matcher: Bash). Blocks git commands that change the index
// or history when they are run by a dev-pipeline phase agent — the pipeline
// never commits; the user stages and commits themselves. Commands from the
// main session or from other agents pass through untouched. Read-only git
// (status, diff, log, show, blame) and the investigation agent's supervised
// `git bisect` / `git worktree` are allowed.
//
// Input: hook JSON on stdin
//   ({ agent_type, tool_name, tool_input: { command } }).
// Output: a PreToolUse "deny" decision on a match; nothing otherwise.
// Always exits 0 — any failure goes to stderr only, never to stdout.

const fs = require('node:fs');

const STDIN_FD = 0;

const PIPELINE_AGENTS = new Set([
  'brainstorm',
  'investigation',
  'planning',
  'implementation',
  'code-review',
  'testing',
  'documentation',
]);

const BLOCKED = [
  'add', 'commit', 'stash', 'reset', 'restore', 'rm', 'mv', 'push', 'tag',
  'rebase', 'merge', 'cherry-pick', 'revert', 'am', 'apply', 'clean',
  'update-index',
];

// `git` at the start of a command segment, optional env assignments and
// global flags (-C dir, -c k=v, --no-pager …), then a blocked subcommand.
const SEGMENT_START = String.raw`(?:^|[;&|(\n]|\$\()\s*`;
const ENV_ASSIGNMENTS = String.raw`(?:\S+=\S+\s+)*`;
const GLOBAL_FLAGS =
  String.raw`(?:\s+(?:-C\s+\S+|-c\s+\S+|--[\w-]+(?:=\S+)?))*`;
const SUBCOMMANDS = BLOCKED
  .map((subcommand) => subcommand.replace('-', '\\-'))
  .join('|');
const GIT_RE = new RegExp(
  `${SEGMENT_START}${ENV_ASSIGNMENTS}git${GLOBAL_FLAGS}\\s+(${SUBCOMMANDS})\\b`,
);

const DENY_ADVICE =
  'The pipeline never stages or commits — leave changes unstaged on disk ' +
  'and list them in your handoff; the user stages and commits. ' +
  'Read-only git (status, diff, log, show, blame) is fine.';

const readInput = () => JSON.parse(fs.readFileSync(STDIN_FD, 'utf8') || '{}');

const agentName = (input) => String(input.agent_type || '').split(':').pop();

const commandOf = (input) => {
  const toolInput = input.tool_input;
  return String((toolInput && toolInput.command) || '');
};

const isGuardedCall = (input, agent) => {
  if (!PIPELINE_AGENTS.has(agent)) return false;
  return !input.tool_name || input.tool_name === 'Bash';
};

const writeDeny = (subcommand, agent) => {
  const reason =
    `dev-pipeline: \`git ${subcommand}\` is blocked inside the ` +
    `${agent} agent. ${DENY_ADVICE}`;
  const decision = {
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision: 'deny',
      permissionDecisionReason: reason,
    },
  };
  process.stdout.write(JSON.stringify(decision) + '\n');
};

const main = () => {
  const input = readInput();
  const agent = agentName(input);
  if (!isGuardedCall(input, agent)) return;
  const match = commandOf(input).match(GIT_RE);
  if (match) writeDeny(match[1], agent);
};

// A hook must never break the session: report on stderr, keep stdout empty
// and the exit code 0, so Claude Code simply lets the command through.
try {
  main();
} catch (error) {
  process.stderr.write(`git-guard: skipped (${error.message})\n`);
}