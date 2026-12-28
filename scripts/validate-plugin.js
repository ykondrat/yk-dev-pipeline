#!/usr/bin/env node
'use strict';

// validate-plugin — static checks for this plugin repo. Zero dependencies.
//
//   node scripts/validate-plugin.js [--json]
//
// Checks:
//   1. syntax      every .js under scripts/ and bin/ parses (node --check)
//   2. frontmatter every agent has name/description/model/tools, a known
//                  model, and its name matches its file name
//   3. roster      models and tools in the skills/SKILL.md roster table
//                  match the agent frontmatter
//   4. paths       every references/…, scripts/…, agents/…, examples/… path
//                  and every ${CLAUDE_PLUGIN_ROOT}/… path mentioned in
//                  agents/, skills/, commands/, references/ and hooks/ exists
//   5. schema      examples/*.json validate against pipeline-state.schema.json
//   6. versions    the version string is identical in every manifest and
//                  example
//   7. hooks       hooks/hooks.json parses and every script it runs exists
//   8. style       every .js under scripts/ and bin/ follows the basic
//                  code-style rules (line length, strict equality, catch
//                  binding named `error`, no `var`)
//
// Exit 0 when everything passes, 1 otherwise.

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { validate } = require('./lib/schema-validate');

const ROOT = path.resolve(__dirname, '..');
const AGENTS = [
  'brainstorm',
  'investigation',
  'planning',
  'implementation',
  'code-review',
  'testing',
  'documentation',
];
const MODELS = ['opus', 'sonnet', 'haiku', 'fable', 'inherit'];
const AGENT_FIELDS = ['name', 'description', 'model', 'tools'];
const MAX_AGENT_DESCRIPTION_CHARS = 1024;
const MAX_SKILL_DESCRIPTION_CHARS = 1536;
const MAX_LINE_CHARS = 80;
const MAX_LISTED_PROBLEMS = 25;
const ROSTER_MODEL_COLUMN = 3;
const ROSTER_TOOLS_COLUMN = 4;
const VERSION_FILES = ['.skillrc.json', 'skills/package.json'];

const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');
const exists = (file) => fs.existsSync(path.join(ROOT, file));
const readJsonIfExists = (file) =>
  (exists(file) ? JSON.parse(read(file)) : null);
const endsWith = (suffix) => (file) => file.endsWith(suffix);

const walk = (dir, filter = null) => {
  const absDir = path.join(ROOT, dir);
  if (!fs.existsSync(absDir)) return [];
  const files = [];
  for (const entry of fs.readdirSync(absDir, { withFileTypes: true })) {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) files.push(...walk(file, filter));
    else if (!filter || filter(file)) files.push(file);
  }
  return files;
};

// --- frontmatter parsing ---------------------------------------------------

const FRONTMATTER_RE = /^---\n([\s\S]*?)\n---/;
const KEY_VALUE_RE = /^([A-Za-z][\w-]*):\s*(.*)$/;
const FOLDED_MARKER_RE = /^>-?\s*$/;

const frontmatter = (text) => {
  const block = text.match(FRONTMATTER_RE);
  if (!block) return null;
  const fields = {};
  let key = null;
  for (const line of block[1].split('\n')) {
    const keyValue = line.match(KEY_VALUE_RE);
    if (keyValue) {
      key = keyValue[1];
      fields[key] = keyValue[2].replace(FOLDED_MARKER_RE, '').trim();
    } else if (key && /^\s+/.test(line)) {
      fields[key] = `${fields[key]} ${line.trim()}`.trim();
    }
  }
  return fields;
};

// --- check runner ------------------------------------------------------------

const results = [];

const check = (name, runCheck) => {
  const problems = [];
  try {
    runCheck(problems);
  } catch (error) {
    problems.push(`check crashed: ${error.message}`);
  }
  results.push({ check: name, ok: !problems.length, problems });
};

// --- syntax ------------------------------------------------------------------

const firstStderrLine = (result) =>
  (result.stderr || '').split('\n').find(Boolean);

const checkSyntax = (problems) => {
  const files = [...walk('scripts', endsWith('.js')), ...walk('bin')];
  for (const file of files) {
    const args = ['--check', path.join(ROOT, file)];
    const result = spawnSync(process.execPath, args, { encoding: 'utf8' });
    if (result.status !== 0) {
      problems.push(`${file}: ${firstStderrLine(result)}`);
    }
  }
};

// --- frontmatter -------------------------------------------------------------

const agentMeta = {};

const checkAgentFields = (file, agent, fields, problems) => {
  for (const field of AGENT_FIELDS) {
    if (!fields[field]) problems.push(`${file}: missing "${field}"`);
  }
  if (fields.name && fields.name !== agent) {
    problems.push(
      `${file}: name "${fields.name}" does not match the file name`,
    );
  }
  if (fields.model && !MODELS.includes(fields.model)) {
    problems.push(`${file}: unknown model "${fields.model}"`);
  }
  const description = fields.description;
  if (description && description.length > MAX_AGENT_DESCRIPTION_CHARS) {
    problems.push(
      `${file}: description is ${description.length} chars ` +
        `(max ${MAX_AGENT_DESCRIPTION_CHARS})`,
    );
  }
};

const checkAgentFile = (agent, problems) => {
  const file = `agents/${agent}.md`;
  if (!exists(file)) {
    problems.push(`${file}: missing`);
    return;
  }
  const fields = frontmatter(read(file));
  if (!fields) {
    problems.push(`${file}: no frontmatter`);
    return;
  }
  agentMeta[agent] = fields;
  checkAgentFields(file, agent, fields, problems);
};

// Every .md in agents/ is registered as an agent — a doc there becomes a
// phantom agent.
const checkNoPhantomAgents = (problems) => {
  for (const file of walk('agents', endsWith('.md'))) {
    const name = path.basename(file, '.md');
    if (AGENTS.includes(name)) continue;
    problems.push(
      `${file}: not a phase agent — every .md in agents/ is loaded as an ` +
        'agent; move docs elsewhere',
    );
  }
};

const checkSkillFile = (file, problems) => {
  const fields = frontmatter(read(file));
  if (!fields || !fields.name || !fields.description) {
    problems.push(`${file}: needs name and description frontmatter`);
    return;
  }
  const length = fields.description.length;
  if (length > MAX_SKILL_DESCRIPTION_CHARS) {
    problems.push(
      `${file}: description is ${length} chars — listings truncate at ` +
        `${MAX_SKILL_DESCRIPTION_CHARS}`,
    );
  }
};

const checkFrontmatter = (problems) => {
  for (const agent of AGENTS) checkAgentFile(agent, problems);
  checkNoPhantomAgents(problems);
  for (const file of walk('skills', endsWith('SKILL.md'))) {
    checkSkillFile(file, problems);
  }
};

// --- roster ------------------------------------------------------------------

const findRosterRow = (skillLines, agent) => {
  // The agent cell may be plain or wrapped in backticks.
  const rowRe = new RegExp(`^\\|[^|]*\\|\\s*\`?${agent}\`?\\s*\\|`);
  return skillLines.find((line) => rowRe.test(line));
};

// The roster names an MCP server once instead of listing its tools.
const rosterToolName = (tool) => {
  if (tool.startsWith('mcp__context7__')) return 'Context7';
  if (tool.startsWith('mcp__claude-in-chrome__')) return 'Chrome';
  return tool;
};

// Sorted, unique and without "(no Edit)" remarks, so order doesn't matter.
const toolSet = (list) => {
  const tools = list
    .replace(/\([^)]*\)/g, '')
    .split(',')
    .map((tool) => rosterToolName(tool.trim()));
  return [...new Set(tools)].sort().join(', ');
};

const checkRoster = (problems) => {
  const skillLines = read('skills/SKILL.md').split('\n');
  for (const agent of AGENTS) {
    const row = findRosterRow(skillLines, agent);
    if (!row) {
      problems.push(`skills/SKILL.md roster: no row for ${agent}`);
      continue;
    }
    const model = row.split('|')[ROSTER_MODEL_COLUMN].trim();
    const meta = agentMeta[agent];
    if (meta && model !== meta.model) {
      problems.push(
        `skills/SKILL.md roster says ${agent} = ${model}, ` +
          `frontmatter says ${meta.model}`,
      );
    }
    const tools = toolSet(row.split('|')[ROSTER_TOOLS_COLUMN]);
    if (meta && tools !== toolSet(meta.tools)) {
      problems.push(
        `skills/SKILL.md roster tools for ${agent}: ${tools}; ` +
          `frontmatter: ${toolSet(meta.tools)}`,
      );
    }
  }
};

// --- paths -------------------------------------------------------------------

const PATH_RE = new RegExp(
  String.raw`(?:\$\{CLAUDE_PLUGIN_ROOT\}\/|\*\*\/)?` +
    String.raw`((?:references|scripts|agents|examples|commands|skills|hooks` +
    String.raw`|bin)\/[\w./{}*-]+?\.(?:json|md|js))(?![\w.])`,
  'g',
);
const TEMPLATE_OR_GLOB_RE = /[{}*]/;

const pathSources = () => [
  ...walk('agents', endsWith('.md')),
  ...walk('skills', endsWith('.md')),
  ...walk('commands', endsWith('.md')),
  ...walk('references', endsWith('.md')),
  ...walk('hooks', endsWith('.json')),
];

const checkPaths = (problems) => {
  for (const file of pathSources()) {
    for (const match of read(file).matchAll(PATH_RE)) {
      const target = match[1];
      if (TEMPLATE_OR_GLOB_RE.test(target)) continue;
      if (!exists(target)) {
        problems.push(`${file}: points to missing ${target}`);
      }
    }
  }
};

// --- schema ------------------------------------------------------------------

const checkSchema = (problems) => {
  const schema = JSON.parse(read('pipeline-state.schema.json'));
  for (const example of walk('examples', endsWith('.json'))) {
    const errors = validate(schema, JSON.parse(read(example)));
    for (const error of errors) problems.push(`${example}: ${error}`);
  }
};

// --- versions ----------------------------------------------------------------

const SCHEMA_VERSION_RE = /Current:\s*([0-9.]+[0-9])/;
const SKILL_VERSION_RE =
  /v(\d+\.\d+\.\d+) schema|"version":\s*"(\d+\.\d+\.\d+)"/g;
const README_VERSION_RE = /v(\d+\.\d+(?:\.\d+)?)/;

const collectManifestVersions = (record) => {
  const market = readJsonIfExists('.claude-plugin/marketplace.json');
  if (market) {
    const metadata = market.metadata;
    if (metadata && metadata.version) {
      record('marketplace.json metadata', metadata.version);
    }
    for (const plugin of market.plugins || []) {
      if (plugin.version) {
        record(`marketplace.json plugin ${plugin.name}`, plugin.version);
      }
    }
  }
  for (const file of VERSION_FILES) {
    const json = readJsonIfExists(file);
    if (json && json.version) record(file, json.version);
  }
};

const collectDocVersions = (record) => {
  const schema = JSON.parse(read('pipeline-state.schema.json'));
  const schemaMatch =
    schema.properties.version.description.match(SCHEMA_VERSION_RE);
  if (schemaMatch) record('pipeline-state.schema.json', schemaMatch[1]);
  for (const example of walk('examples', endsWith('.json'))) {
    const json = JSON.parse(read(example));
    if (json.version) record(example, json.version);
  }
  for (const match of read('skills/SKILL.md').matchAll(SKILL_VERSION_RE)) {
    record('skills/SKILL.md', match[1] || match[2]);
  }
  const readmeTitle = read('README.md').split('\n')[0];
  const readmeMatch = readmeTitle.match(README_VERSION_RE);
  if (readmeMatch) record('README.md title', readmeMatch[1]);
};

const checkVersions = (problems) => {
  const found = [];
  const record = (file, version) => found.push({ file, version });
  const plugin = readJsonIfExists('.claude-plugin/plugin.json');
  if (plugin) record('.claude-plugin/plugin.json', plugin.version);
  collectManifestVersions(record);
  collectDocVersions(record);
  const expected = plugin && plugin.version;
  for (const { file, version } of found) {
    if (version !== expected) {
      problems.push(`${file} has ${version}, plugin.json has ${expected}`);
    }
  }
};

// --- hooks -------------------------------------------------------------------

const HOOK_SCRIPT_RE = /\$\{CLAUDE_PLUGIN_ROOT\}\/([^"\s]+)/;

const checkHookGroups = (event, groups, problems) => {
  for (const group of groups) {
    for (const hook of group.hooks || []) {
      const match = String(hook.command || '').match(HOOK_SCRIPT_RE);
      if (match && !exists(match[1])) {
        problems.push(`hooks ${event}: runs missing ${match[1]}`);
      }
    }
  }
};

const checkHooks = (problems) => {
  if (!exists('hooks/hooks.json')) return;
  const config = JSON.parse(read('hooks/hooks.json'));
  if (!config.hooks) {
    problems.push('hooks/hooks.json: needs a top-level "hooks" object');
  }
  const events = config.hooks || {};
  for (const event of Object.keys(events)) {
    checkHookGroups(event, events[event], problems);
  }
};

// --- style -------------------------------------------------------------------
//
// A per-line regex scan, not a parser. Quoted strings, single-line template
// literals and comments are blanked out before the equality/catch/var rules
// run, but multi-line templates, block comments spanning lines and regex
// literals are not — so rare false positives are possible and accepted.

const URL_RE = /https?:\/\//;
const STRING_LITERAL_RE =
  /'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"|`(?:\\.|[^`\\])*`/g;
const BLOCK_COMMENT_RE = /\/\*.*?\*\//g;
const LINE_COMMENT_RE = /\/\/.*$/;
const STYLE_RULES = [
  { re: /(?<![=!<>])[=!]=(?![=])/, message: 'non-strict equality' },
  { re: /\bcatch\s*\{/, message: '`catch` without an `(error)` binding' },
  {
    re: /\bcatch\s*\(\s*(?:e|err)\s*\)/,
    message: 'catch binding must be named `error`',
  },
  { re: /\bvar\s/, message: '`var` declaration' },
];

const stripLiteralsAndComments = (line) =>
  line
    .replace(STRING_LITERAL_RE, '""')
    .replace(BLOCK_COMMENT_RE, '')
    .replace(LINE_COMMENT_RE, '');

const styleProblemsForLine = (line) => {
  const problems = [];
  const lengthChars = [...line].length;
  if (lengthChars > MAX_LINE_CHARS && !URL_RE.test(line)) {
    problems.push(`line is ${lengthChars} chars (max ${MAX_LINE_CHARS})`);
  }
  const code = stripLiteralsAndComments(line);
  for (const rule of STYLE_RULES) {
    if (rule.re.test(code)) problems.push(rule.message);
  }
  return problems;
};

const checkStyle = (problems) => {
  const files = [
    ...walk('scripts', endsWith('.js')),
    ...walk('bin'),
  ];
  for (const file of files) {
    const lines = read(file).split('\n');
    for (let index = 0; index < lines.length; index++) {
      for (const message of styleProblemsForLine(lines[index])) {
        problems.push(`${file}:${index + 1}: ${message}`);
      }
    }
  }
};

// --- report ------------------------------------------------------------------

const writeLine = (text) => process.stdout.write(`${text}\n`);

const printResult = (result) => {
  const count = result.ok ? '' : ` (${result.problems.length})`;
  writeLine(`${result.ok ? '✅' : '❌'} ${result.check}${count}`);
  const listed = result.problems.slice(0, MAX_LISTED_PROBLEMS);
  for (const problem of listed) writeLine(`     - ${problem}`);
  const hiddenCount = result.problems.length - MAX_LISTED_PROBLEMS;
  if (hiddenCount > 0) writeLine(`     … ${hiddenCount} more`);
};

const report = (isOk) => {
  if (process.argv.includes('--json')) {
    writeLine(JSON.stringify({ ok: isOk, results }));
    return;
  }
  for (const result of results) printResult(result);
  writeLine(isOk ? '\nAll checks passed.' : '\nSome checks failed.');
};

check('syntax', checkSyntax);
check('frontmatter', checkFrontmatter);
check('roster', checkRoster);
check('paths', checkPaths);
check('schema', checkSchema);
check('versions', checkVersions);
check('hooks', checkHooks);
check('style', checkStyle);

const isOk = results.every((result) => result.ok);
report(isOk);
process.exitCode = isOk ? 0 : 1;