'use strict';

// devpipe doc-drift — compare what the code uses with what the docs mention.
//   env vars : process.env.X / process.env['X'] / import.meta.env.X in source
//              vs README.md, docs/**/*.md, .env.example
//   routes   : app|router|server|fastify
//              .get/.post/.put/.patch/.delete('/path') in source vs the same
//              docs
// → {env:{used, undocumented[], stale[]}, routes:{found, undocumented[]}}
// Heuristic (regex), not a parser — treat results as leads to check.

const fs = require('node:fs');
const { git, readText, emit } = require('../cli-util');

const sourceOf = (parts, separator) =>
  parts.map((part) => part.source).join(separator);

const CODE_FILE_RE = /\.(m|c)?[jt]sx?$/;
const TEST_FILE_RE = /(\.test\.|\.spec\.|__tests__|\/tests?\/)/;
const ENV_ACCESS_PATTERNS = [
  /process\.env\.([A-Z][A-Z0-9_]+)/,
  /process\.env\[['"]([A-Z][A-Z0-9_]+)['"]\]/,
  /import\.meta\.env\.([A-Z][A-Z0-9_]+)/,
];
const ENV_RE = new RegExp(`(?:${sourceOf(ENV_ACCESS_PATTERNS, '|')})`, 'g');
const ROUTE_PATTERN_PARTS = [
  /\b(?:app|router|server|fastify|api|route[rs]?)/,
  /\s*\.\s*(get|post|put|patch|delete)/,
  /\s*\(\s*['"`](\/[^'"`]*)['"`]/,
];
const ROUTE_RE = new RegExp(sourceOf(ROUTE_PATTERN_PARTS, ''), 'gi');
const ENV_EXAMPLE_VAR_RE = /^\s*([A-Z][A-Z0-9_]+)\s*=/gm;
const ENV_EXAMPLE_FILES = ['.env.example', '.env.sample', '.env.template'];
const BUILTIN_ENV = new Set([
  'NODE_ENV',
  'CI',
  'HOME',
  'PATH',
  'PWD',
  'TZ',
  'DEBUG',
  'npm_package_version',
]);

const listFiles = () => {
  const args = ['ls-files', '--cached', '--others', '--exclude-standard'];
  const listed = (git(args) || '').split('\n').filter(Boolean);
  return listed.filter((file) => fs.existsSync(file));
};

const isCodeFile = (file) =>
  CODE_FILE_RE.test(file) &&
  !TEST_FILE_RE.test(file) &&
  !file.includes('node_modules');

const isDocFile = (file) =>
  file === 'README.md' || (file.startsWith('docs/') && file.endsWith('.md'));

const collectUsage = (sources) => {
  const env = new Set();
  const routes = new Map();
  for (const file of sources) {
    const text = readText(file) || '';
    for (const match of text.matchAll(ENV_RE)) {
      env.add(match[1] || match[2] || match[3]);
    }
    for (const match of text.matchAll(ROUTE_RE)) {
      routes.set(`${match[1].toUpperCase()} ${match[2]}`, file);
    }
  }
  return { env, routes };
};

const envReport = (env, docs, envExample) => {
  const used = [...env].filter((name) => !BUILTIN_ENV.has(name)).sort();
  const isDocumented = (name) => new RegExp(`\\b${name}\\b`).test(docs);
  const exampleText = envExample ? readText(envExample) || '' : '';
  const exampleVars = [...exampleText.matchAll(ENV_EXAMPLE_VAR_RE)].map(
    (match) => match[1],
  );
  return {
    used: used.length,
    undocumented: used.filter((name) => !isDocumented(name)),
    stale_in_env_example: exampleVars.filter((name) => !env.has(name)),
  };
};

const routesReport = (routes, docs) => {
  const routeList = [...routes.keys()].sort();
  const undocumented = routeList
    .filter((route) => !docs.includes(route.split(' ')[1]))
    .map((route) => ({ route, file: routes.get(route) }));
  return { found: routeList.length, undocumented };
};

const run = () => {
  const files = listFiles();
  const docFiles = files.filter(isDocFile);
  const envExample = ENV_EXAMPLE_FILES.find((file) => fs.existsSync(file));
  const docsChecked = [...docFiles, envExample].filter(Boolean);
  const docs = docsChecked.map((file) => readText(file) || '').join('\n');
  const usage = collectUsage(files.filter(isCodeFile));
  emit({
    ok: true,
    docs_checked: docsChecked,
    env: envReport(usage.env, docs, envExample),
    routes: routesReport(usage.routes, docs),
  });
};

module.exports = { run };
