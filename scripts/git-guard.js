#!/usr/bin/env node
'use strict';

// PreToolUse hook (matcher: Bash). Blocks git commands that change the index
// or history, discard work or switch branches when they are run by a
// dev-pipeline phase agent — the pipeline never commits; the user stages and
// commits themselves. Commands from the main session or from other agents pass
// through untouched. Read-only git (status, diff, log, show, blame), creating
// a branch, and the investigation agent's supervised `git bisect` /
// `git worktree` are allowed.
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
  'add', 'commit', 'stash', 'reset', 'restore', 'rm', 'mv', 'push', 'pull',
  'tag', 'rebase', 'merge', 'cherry-pick', 'revert', 'am', 'apply', 'clean',
  'update-index', 'checkout', 'switch', 'branch',
];

// Safe forms of a blocked subcommand, tested against its arguments. A new
// branch keeps uncommitted work; -B, -C and -f can lose commits.
const SAFE_ARGS = new Map([
  ['stash', /^\s+(?:list|show)\b/],
  ['checkout', /^\s+-b\s/],
  ['switch', /^\s+(?:-c|--create)\s/],
  [
    'branch',
    /^(?!.*\s(?:-[a-zA-Z]*[dDmMCf]|--(?:delete|move|copy|force)\b))/,
  ],
]);

// A git call at the start of a command segment: after a separator, a shell
// keyword or a wrapper (sudo, xargs …), or inside `bash -c '…'` / eval.
// Then optional env assignments and global flags (-C dir, -c k=v …).
// This catches mistakes, not a determined bypass (aliases, scripts).
// VALUE takes one plain character per step: a nested `+` would backtrack
// exponentially on long commands.
const VALUE = String.raw`(?:"[^"]*"|'[^']*'|[^\s"'])+`;
const SEGMENT_START = String.raw`(?:^|[;&|(\n\x60])[ \t]*`;
const WRAPPERS =
  String.raw`(?:(?:then|do|else|elif|if|while|until|!|\{|sudo|command|exec` +
  String.raw`|env|time|nohup|xargs)(?:\s+-\S+)*\s+)*`;
const SHELL_STRING =
  String.raw`(?:(?:(?:\S*\/)?(?:ba|z)?sh(?:\s+-\w+)*\s+-\w*c\s+["']` +
  String.raw`|eval\s+["']?)\s*)?`;
const ENV_ASSIGNMENTS = String.raw`(?:\w+=(?:${VALUE})?\s+)*`;
const GLOBAL_FLAGS =
  String.raw`(?:\s+(?:-[Cc]\s+${VALUE}|-[pP]|--[\w-]+(?:=${VALUE})?))*`;
const GIT_RE = new RegExp(
  `${SEGMENT_START}${WRAPPERS}${SHELL_STRING}${ENV_ASSIGNMENTS}` +
    String.raw`(?:[^\s"'=]*\/)?git${GLOBAL_FLAGS}` +
    String.raw`\s+(${BLOCKED.join('|')})(?![\w-])`,
  'g',
);
const SEGMENT_END_RE = /[;&|\n]/;

const DENY_ADVICE =
  'The pipeline never stages, commits, discards work or switches to an ' +
  'existing branch — leave changes unstaged on disk and list them in your ' +
  'handoff; the user stages and commits. ' +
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

// Returns the first blocked subcommand, or null when every call is allowed.
const findBlocked = (command) => {
  for (const match of command.matchAll(GIT_RE)) {
    const rest = command.slice(match.index + match[0].length);
    const args = rest.split(SEGMENT_END_RE, 1)[0];
    const safeArgs = SAFE_ARGS.get(match[1]);
    if (!safeArgs || !safeArgs.test(args)) return match[1];
  }
  return null;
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
  const subcommand = findBlocked(commandOf(input));
  if (subcommand) writeDeny(subcommand, agent);
};

// A hook must never break the session: report on stderr, keep stdout empty
// and the exit code 0, so Claude Code simply lets the command through.
try {
  main();
} catch (error) {
  process.stderr.write(`git-guard: skipped (${error.message})\n`);
}