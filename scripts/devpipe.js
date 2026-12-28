#!/usr/bin/env node
'use strict';

// devpipe — deterministic helpers for the dev-pipeline agents. Each
// subcommand does work an agent would otherwise do by reading files and
// reasoning, and prints compact JSON. Installed on PATH via the plugin's bin/
// directory, so agents just run `devpipe …`.

const { parseArgs, emit, UsageError } = require('./lib/cli-util');

const EXIT_USAGE = 2;
const EXIT_INTERNAL_ERROR = 2;
const HELP_FLAGS = new Set(['-h', '--help', 'help']);

const COMMANDS = new Map([
  ['state', {
    module: './lib/cmd/state',
    summary: 'validate | get [path] | set <phase|root> k=v… | ' +
      'merge <phase|root> < json | init …',
  }],
  ['next', {
    module: './lib/cmd/next',
    summary: 'decide the next pipeline action from pipeline-state.json',
  }],
  ['preflight', {
    module: './lib/cmd/preflight',
    summary: 'all Preflight checks with named codes [--skip-context7]',
  }],
  ['stack', {
    module: './lib/cmd/stack',
    summary:
      'detect runtime, package manager, framework, test runner, lint, db',
  }],
  ['gate', {
    module: './lib/cmd/gate',
    summary: 'fast | final [--record <phase>] [--dry-run] — ' +
      'run the quality gate, print only failures',
  }],
  ['plan', {
    module: './lib/cmd/plan',
    summary:
      'list | task <N> | next-batch [--size 3] — read plan.md in pieces',
  }],
  ['review-scope', {
    module: './lib/cmd/review-scope',
    summary: 'base, changed files (incl. uncommitted), size, risk [--base ref]',
  }],
  ['review-pack', {
    module: './lib/cmd/review-pack',
    summary: '[--base ref] [--since-review] — scope, checks and the full ' +
      'diff in one file',
  }],
  ['coverage', {
    module: './lib/cmd/coverage',
    summary: '[--threshold 80] — totals + files below threshold',
  }],
  ['doc-drift', {
    module: './lib/cmd/doc-drift',
    summary: 'env vars and routes used in code but missing from docs',
  }],
  ['stats', {
    module: './lib/cmd/stats',
    summary: '[--all] [--since YYYY-MM-DD] [--json] — time, turns and ' +
      'tokens per phase, effort and model',
  }],
]);

const help = () => {
  const names = [...COMMANDS.keys()];
  const width = Math.max(...names.map((name) => name.length));
  const rows = names.map((name) => {
    const summary = COMMANDS.get(name).summary;
    return `  ${name.padEnd(width)}  ${summary}`;
  });
  process.stdout.write(`devpipe <command> [args]\n\n${rows.join('\n')}\n`);
};

const main = () => {
  const argv = process.argv.slice(2);
  const command = argv[0];
  if (!command || HELP_FLAGS.has(command)) {
    help();
    return;
  }
  const entry = COMMANDS.get(command);
  if (!entry) {
    const commands = [...COMMANDS.keys()];
    emit({ ok: false, error: `unknown command "${command}"`, commands });
    process.exitCode = EXIT_USAGE;
    return;
  }
  require(entry.module).run(parseArgs(argv.slice(1)));
};

const messageOf = (error) =>
  error && error.message ? error.message : String(error);

try {
  main();
} catch (error) {
  // A UsageError is bad input; anything else is a devpipe bug. Both keep the
  // same {ok:false,error} contract so an agent can always parse the output.
  const isUsage = error instanceof UsageError;
  emit({ ok: false, error: messageOf(error) });
  process.exitCode = isUsage ? EXIT_USAGE : EXIT_INTERNAL_ERROR;
}
