#!/usr/bin/env node
'use strict';

// Ensure the Context7 MCP server (up-to-date library docs) is configured in
// Claude Code. Context7 is an MCP server from Upstash; it's added with the
// `claude` CLI:
//   claude mcp add --scope user context7 -- npx -y @upstash/context7-mcp
// (works without an API key at basic rate limits). Detection:
// `claude mcp list`.
//
// Usage:
//   node scripts/ensure-context7.js            # detect; if missing, plan +
//                                              # confirm + add
//   node scripts/ensure-context7.js --check    # detect only, never modify
//   node scripts/ensure-context7.js --dry-run  # print the plan, change nothing
//   node scripts/ensure-context7.js --yes      # add without the confirm prompt
//   node scripts/ensure-context7.js --scope=user|project|local  (default: user)
//   node scripts/ensure-context7.js --transport=stdio|http      (default: auto)
//   node scripts/ensure-context7.js --api-key=KEY                (optional)
//   node scripts/ensure-context7.js --json     # machine-readable result line

const { spawnSync } = require('node:child_process');
const readline = require('node:readline');
const { stdout, stdin } = require('node:process');
const { makeColors, resolveColor } = require('./lib/render');

const PROBE_TIMEOUT_MS = 20000;
const EXIT_OK = 0;
const EXIT_FAILED = 1;
const CONTEXT7_HTTP_URL = 'https://mcp.context7.com/mcp';
const CONTEXT7_STDIO_PACKAGE = '@upstash/context7-mcp';

const argv = process.argv.slice(2);
const hasFlag = (name) => argv.includes(name);
const valueOf = (name, fallback = null) => {
  const prefix = name + '=';
  const arg = argv.find((candidate) => candidate.startsWith(prefix));
  return arg ? arg.slice(prefix.length) : fallback;
};
const opts = {
  check: hasFlag('--check'),
  dryRun: hasFlag('--dry-run'),
  yes: hasFlag('--yes') || hasFlag('-y'),
  json: hasFlag('--json'),
  help: hasFlag('--help') || hasFlag('-h'),
  scope: valueOf('--scope', 'user'),
  transport: valueOf('--transport', null),
  apiKey: valueOf('--api-key', process.env.CONTEXT7_API_KEY || null),
};
const isTTY = Boolean(stdout.isTTY);
const colors = makeColors(resolveColor({ argv, env: process.env, isTTY }));

const HELP = `ensure-context7 — configure the Context7 MCP server in Claude Code

Usage: node scripts/ensure-context7.js [options]

Options:
  --check                 Detect only; never modify config
  --dry-run               Print the plan; change nothing
  --yes, -y               Add without the confirmation prompt
  --scope=user|project|local   MCP scope (default: user)
  --transport=stdio|http  Transport (default: stdio if npx present, else http)
  --api-key=KEY           Context7 API key (optional; higher rate limits)
  --json                  Print a machine-readable result line
  --color=auto|always|never
  -h, --help              Show this help
`;

// Run a command for its output. A throw from spawnSync is reported as a
// failed probe ({ ok: false }) — the caller only needs to know the tool is
// unusable.
const probe = (cmd, args = []) => {
  const spawnOptions = { encoding: 'utf8', timeout: PROBE_TIMEOUT_MS };
  try {
    const result = spawnSync(cmd, args, spawnOptions);
    const out = `${result.stdout || ''}${result.stderr || ''}`;
    return { ok: result.status === 0, out, code: result.status };
  } catch (error) {
    return { ok: false, out: '', code: null };
  }
};

const isClaudePresent = () => probe('claude', ['--version']).ok;

const detectContext7 = () => {
  const result = probe('claude', ['mcp', 'list']);
  if (!result.ok) return { checked: false, found: false };
  return { checked: true, found: /context7/i.test(result.out) };
};

const line = (text) => stdout.write(text + '\n');

const finish = (result, exitCode) => {
  if (opts.json) line(JSON.stringify(result));
  process.exit(exitCode);
};

const buildCommand = (transport) => {
  const scope = `--scope ${opts.scope}`;
  if (transport === 'http') {
    const header = opts.apiKey
      ? ` --header "CONTEXT7_API_KEY: ${opts.apiKey}"`
      : '';
    return (
      `claude mcp add ${scope}${header} ` +
      `--transport http context7 ${CONTEXT7_HTTP_URL}`
    );
  }
  const key = opts.apiKey ? ` --api-key ${opts.apiKey}` : '';
  return (
    `claude mcp add ${scope} context7 -- ` +
    `npx -y ${CONTEXT7_STDIO_PACKAGE}${key}`
  );
};

const runShell = (cmd) => {
  line(`\n  ${colors.gray('$')} ${colors.bold(cmd)}`);
  return spawnSync('sh', ['-c', cmd], { stdio: 'inherit' }).status === 0;
};

const confirm = (question) =>
  new Promise((resolve) => {
    const rl = readline.createInterface({ input: stdin, output: stdout });
    rl.question(question, (answer) => {
      rl.close();
      resolve(/^y(es)?$/i.test((answer || '').trim()));
    });
  });

const printHeader = () => {
  const title = colors.bold('Context7');
  line('');
  line(`  ${colors.cyan('◆')} ${title} — up-to-date library docs (MCP)`);
};

const printNoClaude = () => {
  const missing = '✗ Claude Code CLI (`claude`) not found on PATH.';
  const addCommand = colors.cyan('claude mcp add');
  line(`  ${colors.red(missing)}`);
  line(`  Install Claude Code, then re-run — this uses ${addCommand}.\n`);
};

const printDetection = (isFound) => {
  if (isFound) {
    const detail = colors.dim('(context7 is in `claude mcp list`)');
    line(`  ${colors.green('✅ configured')}  ${detail}\n`);
    return;
  }
  const detail = colors.dim('(not in `claude mcp list`)');
  line(`  ${colors.yellow('◇ not configured')}  ${detail}`);
};

// stdio needs npx; without it fall back to the remote http endpoint.
const chooseTransport = () => {
  if (opts.transport) return opts.transport;
  return probe('npx', ['--version']).ok ? 'stdio' : 'http';
};

const printPlan = (transport, cmd) => {
  const keyNote = opts.apiKey
    ? colors.dim(' (with API key)')
    : colors.dim(' (no API key — basic rate limits)');
  const via = colors.bold(transport);
  const scope = colors.bold(opts.scope);
  line('');
  line(
    `  ${colors.gray('Plan')}  add context7 via ${via} at scope ${scope}` +
      keyNote,
  );
  line(`    ${colors.gray('$')} ${cmd}`);
};

const printRefusal = () => {
  const refusal = 'Refusing to modify MCP config without confirmation.';
  line(
    `\n  ${colors.yellow(refusal)} Re-run with ${colors.cyan('--yes')}.\n`,
  );
};

// --yes skips the prompt; a non-interactive stdin refuses rather than
// changing config unattended.
const isAddConfirmed = async () => {
  if (opts.yes) return true;
  if (!stdin.isTTY) {
    printRefusal();
    return false;
  }
  const question = colors.cyan('Add the Context7 MCP server?');
  const isAccepted = await confirm(`\n  ${question} [y/N] `);
  if (!isAccepted) line(`\n  ${colors.dim('Cancelled.')}\n`);
  return isAccepted;
};

const printAdded = () => {
  const restart = colors.yellow('↻ Restart Claude Code (or reconnect MCP)');
  const tools = colors.cyan('mcp__context7__*');
  const detail = colors.dim('context7 added to Claude Code');
  line(`  ${colors.green('✅ configured')}  ${detail}`);
  line(`  ${restart} for the ${tools} tools to load this session.\n`);
};

const printNotListedYet = () => {
  const warning =
    '⚠ Ran the add command, but context7 is not showing in ' +
    '`claude mcp list` yet.';
  const list = colors.cyan('claude mcp list');
  const get = colors.cyan('claude mcp get context7');
  line(`  ${colors.yellow(warning)}`);
  line(`  Check ${list} / ${get}.\n`);
};

const addAndVerify = (transport, cmd) => {
  if (!runShell(cmd)) {
    line(`\n  ${colors.red('✗ `claude mcp add` failed.')}\n`);
    const result = { configured: false, method: transport, failed: true };
    return finish(result, EXIT_FAILED);
  }
  const after = detectContext7();
  line('');
  if (after.found) {
    printAdded();
    const result = {
      configured: true,
      method: transport,
      needsReconnect: true,
    };
    return finish(result, EXIT_OK);
  }
  printNotListedYet();
  return finish({ configured: false, method: transport }, EXIT_FAILED);
};

const configure = async () => {
  const transport = chooseTransport();
  const cmd = buildCommand(transport);
  printPlan(transport, cmd);
  if (opts.dryRun) {
    line(`\n  ${colors.dim('--dry-run: nothing changed.')}\n`);
    const result = { configured: false, planned: transport, command: cmd };
    return finish(result, EXIT_OK);
  }
  if (!(await isAddConfirmed())) {
    return finish({ configured: false, confirmed: false }, EXIT_FAILED);
  }
  return addAndVerify(transport, cmd);
};

const main = async () => {
  if (opts.help) {
    stdout.write(HELP);
    return;
  }
  printHeader();
  if (!isClaudePresent()) {
    printNoClaude();
    return finish({ configured: false, reason: 'no-claude-cli' }, EXIT_FAILED);
  }
  const detection = detectContext7();
  printDetection(detection.found);
  if (detection.found) {
    return finish({ configured: true, method: 'present' }, EXIT_OK);
  }
  if (opts.check) {
    line(`\n  ${colors.dim('--check: detection only, nothing changed.')}\n`);
    return finish({ configured: false }, EXIT_FAILED);
  }
  return configure();
};

main().catch((error) => {
  const message = error && error.message ? error.message : error;
  process.stderr.write(`ensure-context7 failed: ${message}\n`);
  process.exit(EXIT_FAILED);
});
