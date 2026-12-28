'use strict';

// Behaviour tests for the PreToolUse git hook.
// Run: node --test tests/*.test.js

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const path = require('node:path');

const GUARD = path.resolve(__dirname, '..', 'scripts', 'git-guard.js');
const PIPELINE_AGENT = 'dev-pipeline:implementation';

// Far below the hook's 10 s limit in hooks/hooks.json.
const MAX_GUARD_MS = 3000;

const isDenied = (command, agent = PIPELINE_AGENT) => {
  const res = spawnSync(process.execPath, [GUARD], {
    encoding: 'utf8',
    timeout: MAX_GUARD_MS,
    input: JSON.stringify({
      agent_type: agent,
      tool_name: 'Bash',
      tool_input: { command },
    }),
  });
  assert.equal(res.status, 0);
  assert.equal(res.stderr, '');
  if (!res.stdout) return false;
  const { hookSpecificOutput } = JSON.parse(res.stdout);
  return hookSpecificOutput.permissionDecision === 'deny';
};

const DENIED = [
  'git add .',
  'git -C . commit -m a',
  'git -C "my dir" add .',
  'GIT_EDITOR="vi -e" git commit',
  'npm test && git push',
  // Commands that discard work or move HEAD
  'git checkout -- .',
  'git checkout .',
  'git checkout main',
  'git checkout -B main',
  'git switch main',
  'git switch -C main',
  'git branch -D topic',
  'git branch --delete topic',
  'git branch -f main HEAD~1',
  'git pull',
  'git stash',
  'git stash pop',
  // Wrapped commands
  'if true; then git add .; fi',
  'for f in a b; do git add $f; done',
  "bash -c 'git add .'",
  'sh -c "cd src && git add ."',
  'bash -lc "git add ."',
  'eval "git add ."',
  'sudo git add .',
  '/usr/bin/git add .',
  'git ls-files -m | xargs git add',
  'echo `git add .`',
  // An allowed call must not hide a blocked one
  'git stash list; git stash drop',
  'git checkout -b topic && git add .',
];

const ALLOWED = [
  'git status --porcelain',
  'git diff HEAD -- src/a.js',
  'git log --oneline -5',
  'git show HEAD:src/a.js',
  'git merge-base HEAD main',
  'git stash list',
  'git stash show -p',
  'git branch',
  'git branch --merged main',
  'git branch --format="%(refname)"',
  // A new branch keeps uncommitted work; implementation may offer one
  'git checkout -b topic',
  'git switch -c topic',
  'git switch --create topic',
  // The investigation agent's supervised bisect
  'git bisect start',
  'git bisect reset',
  'git worktree add /tmp/x HEAD',
  'git worktree remove /tmp/x',
  // Mentions, not calls
  'echo "never run git add"',
  "grep -rn 'git commit' docs",
];

for (const command of DENIED) {
  test(`denies: ${command}`, () => assert.equal(isDenied(command), true));
}

for (const command of ALLOWED) {
  test(`allows: ${command}`, () => assert.equal(isDenied(command), false));
}

const LONG_COMMANDS = [
  `git ${'--a=bbbbbbbbbbbbbbbb '.repeat(3000)}x`,
  `git --a=${'b'.repeat(20000)}"`,
  `X=${'b'.repeat(20000)}" git`,
  `${'X=b '.repeat(5000)}x`,
  `${'sudo -n '.repeat(5000)}x`,
  `bash ${'-l '.repeat(5000)}x`,
  '/'.repeat(20000),
  ' '.repeat(20000),
  '\n'.repeat(20000),
];

LONG_COMMANDS.forEach((command, index) => {
  test(`stays fast on long command ${index + 1}`, () => {
    assert.equal(isDenied(command), false);
  });
});

test('leaves the main session and other agents alone', () => {
  assert.equal(isDenied('git add .', ''), false);
  assert.equal(isDenied('git add .', 'general-purpose'), false);
});
