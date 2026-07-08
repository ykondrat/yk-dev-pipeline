#!/usr/bin/env node
'use strict';

// Ensure the Context7 MCP server (up-to-date library docs) is configured in Claude
// Code. Context7 is an MCP server from Upstash; it's added with the `claude` CLI:
//   claude mcp add --scope user context7 -- npx -y @upstash/context7-mcp
// (works without an API key at basic rate limits). Detection: `claude mcp list`.
//
// Usage:
//   node scripts/ensure-context7.js            # detect; if missing, plan + confirm + add
//   node scripts/ensure-context7.js --check    # detect only, never modify config
//   node scripts/ensure-context7.js --dry-run  # print the plan, change nothing
//   node scripts/ensure-context7.js --yes      # add without the confirm prompt
//   node scripts/ensure-context7.js --scope=user|project|local   (default: user)
//   node scripts/ensure-context7.js --transport=stdio|http       (default: auto)
//   node scripts/ensure-context7.js --api-key=KEY                 (optional)
//   node scripts/ensure-context7.js --json     # machine-readable result line

const { spawnSync } = require('node:child_process');
const readline = require('node:readline');
const { stdout, stdin } = require('node:process');
const { makeColors, resolveColor } = require('./lib/render');

const argv = process.argv.slice(2);
const flag = (name) => argv.includes(name);
const valOf = (name, def = null) => {
  const a = argv.find((x) => x.startsWith(name + '='));
  return a ? a.slice(name.length + 1) : def;
};
const opts = {
  check: flag('--check'),
  dryRun: flag('--dry-run'),
  yes: flag('--yes') || flag('-y'),
  json: flag('--json'),
  help: flag('--help') || flag('-h'),
  scope: valOf('--scope', 'user'),
  transport: valOf('--transport', null),
  apiKey: valOf('--api-key', process.env.CONTEXT7_API_KEY || null),
};
const c = makeColors(resolveColor({ argv, env: process.env, isTTY: Boolean(stdout.isTTY) }));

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

const probe = (cmd, args = []) => {
  try {
    const r = spawnSync(cmd, args, { encoding: 'utf8', timeout: 20000 });
    return { ok: r.status === 0, out: `${r.stdout || ''}${r.stderr || ''}`, code: r.status };
  } catch {
    return { ok: false, out: '', code: null };
  }
};

const claudePresent = () => probe('claude', ['--version']).ok;
const detectContext7 = () => {
  const r = probe('claude', ['mcp', 'list']);
  if (!r.ok) return { checked: false, found: false };
  return { checked: true, found: /context7/i.test(r.out) };
};

const line = (s) => stdout.write(s + '\n');
const finish = (result, code) => {
  if (opts.json) line(JSON.stringify(result));
  process.exit(code);
};

const buildCommand = (transport) => {
  const scope = `--scope ${opts.scope}`;
  if (transport === 'http') {
    const header = opts.apiKey ? ` --header "CONTEXT7_API_KEY: ${opts.apiKey}"` : '';
    return `claude mcp add ${scope}${header} --transport http context7 https://mcp.context7.com/mcp`;
  }
  const key = opts.apiKey ? ` --api-key ${opts.apiKey}` : '';
  return `claude mcp add ${scope} context7 -- npx -y @upstash/context7-mcp${key}`;
};

const runShell = (cmd) => {
  line(`\n  ${c.gray('$')} ${c.bold(cmd)}`);
  return spawnSync('sh', ['-c', cmd], { stdio: 'inherit' }).status === 0;
};

const confirm = (q) =>
  new Promise((resolve) => {
    const rl = readline.createInterface({ input: stdin, output: stdout });
    rl.question(q, (a) => {
      rl.close();
      resolve(/^y(es)?$/i.test((a || '').trim()));
    });
  });

const main = async () => {
  if (opts.help) {
    stdout.write(HELP);
    return;
  }

  line('');
  line(`  ${c.cyan('◆')} ${c.bold('Context7')} — up-to-date library docs (MCP)`);

  if (!claudePresent()) {
    line(`  ${c.red('✗ Claude Code CLI (`claude`) not found on PATH.')}`);
    line(`  Install Claude Code, then re-run — this uses ${c.cyan('claude mcp add')}.\n`);
    return finish({ configured: false, reason: 'no-claude-cli' }, 1);
  }

  // 1. Already configured?
  const d = detectContext7();
  if (d.found) {
    line(`  ${c.green('✅ configured')}  ${c.dim('(context7 is in `claude mcp list`)')}\n`);
    return finish({ configured: true, method: 'present' }, 0);
  }
  line(`  ${c.yellow('◇ not configured')}  ${c.dim('(not in `claude mcp list`)')}`);

  if (opts.check) {
    line(`\n  ${c.dim('--check: detection only, nothing changed.')}\n`);
    return finish({ configured: false }, 1);
  }

  // 2. Choose transport (stdio needs npx; else remote http).
  const npx = probe('npx', ['--version']).ok;
  const transport = opts.transport || (npx ? 'stdio' : 'http');
  const cmd = buildCommand(transport);

  line('');
  line(`  ${c.gray('Plan')}  add context7 via ${c.bold(transport)} at scope ${c.bold(opts.scope)}${opts.apiKey ? c.dim(' (with API key)') : c.dim(' (no API key — basic rate limits)')}`);
  line(`    ${c.gray('$')} ${cmd}`);

  if (opts.dryRun) {
    line(`\n  ${c.dim('--dry-run: nothing changed.')}\n`);
    return finish({ configured: false, planned: transport, command: cmd }, 0);
  }

  let go = opts.yes;
  if (!go) {
    if (stdin.isTTY) {
      go = await confirm(`\n  ${c.cyan('Add the Context7 MCP server?')} [y/N] `);
    } else {
      line(`\n  ${c.yellow('Refusing to modify MCP config without confirmation.')} Re-run with ${c.cyan('--yes')}.\n`);
      return finish({ configured: false, confirmed: false }, 1);
    }
  }
  if (!go) {
    line(`\n  ${c.dim('Cancelled.')}\n`);
    return finish({ configured: false, confirmed: false }, 1);
  }

  // 3. Execute + verify.
  if (!runShell(cmd)) {
    line(`\n  ${c.red('✗ `claude mcp add` failed.')}\n`);
    return finish({ configured: false, method: transport, failed: true }, 1);
  }

  const after = detectContext7();
  line('');
  if (after.found) {
    line(`  ${c.green('✅ configured')}  ${c.dim('context7 added to Claude Code')}`);
    line(`  ${c.yellow('↻ Restart Claude Code (or reconnect MCP)')} for the ${c.cyan('mcp__context7__*')} tools to load this session.\n`);
    return finish({ configured: true, method: transport, needsReconnect: true }, 0);
  }
  line(`  ${c.yellow('⚠ Ran the add command, but context7 is not showing in `claude mcp list` yet.')}`);
  line(`  Check ${c.cyan('claude mcp list')} / ${c.cyan('claude mcp get context7')}.\n`);
  return finish({ configured: false, method: transport }, 1);
};

main().catch((error) => {
  process.stderr.write(`ensure-context7 failed: ${error && error.message ? error.message : error}\n`);
  process.exit(1);
});
