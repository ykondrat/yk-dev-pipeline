'use strict';

// devpipe plan — read plan.md in pieces instead of re-reading the whole file.
//   devpipe plan list               → [{n, title, depends[]}]  (one per task)
//   devpipe plan task <N>           → the full text of task N
//   devpipe plan next-batch [--size 3]
//        → the next tasks after phases.implementation.last_completed_task
//          whose dependencies are done, as full text (default size 3)
// Tasks are the "### Task N: Title" sections of plan.md.

const path = require('node:path');
const {
  UsageError,
  readText,
  readJson,
  emit,
  emitFailure,
} = require('../cli-util');
const { findStateFile } = require('../state');

const DEFAULT_BATCH_SIZE = 3;
const TASK_HEADING_RE = /^###\s+Task\s+(\d+)\s*[:—-]?\s*(.*)$/gm;
const NEXT_H2_RE = /^##\s(?!#)/m;
// Matches "- **Depends on**: …" with or without the bold markers.
const DEPENDS_LINE_RE = /(?:\*\*)?Depends on(?:\*\*)?\s*:?\s*(.*)/i;
// "Task 1, Task 2", "Tasks 3, 4 and 5", "Tasks 3-5" and bare "1, 2".
const TASK_LIST_RE =
  /(?:^|\bTasks?)\s*(\d+(?:\s*(?:,\s*and|,|and|&|-|–|—)\s*\d+)*)/gi;
const TASK_RANGE_RE = /(\d+)(?:\s*[-–—]\s*(\d+))?/g;
// Bold or code markers and "(why)" remarks, which may hold other numbers.
const DEPENDS_NOISE_RE = /[*`]|\([^)]*\)/g;
const USAGE = 'usage: devpipe plan list | task <N> | next-batch [--size 3]';

// A task ends at the next task heading, or earlier at the next `## ` section.
const taskBody = (text, headings, index) => {
  const start = headings[index].index;
  const isLast = index + 1 >= headings.length;
  const end = isLast ? text.length : headings[index + 1].index;
  const body = text.slice(start, end);
  const nextH2 = body.search(NEXT_H2_RE);
  return nextH2 > 0 ? body.slice(0, nextH2) : body;
};

const expandRange = (match) => {
  const first = Number(match[1]);
  const last = Number(match[2] || first);
  const length = Math.max(1, last - first + 1);
  return Array.from({ length }, (_, offset) => first + offset);
};

const parseDepends = (body) => {
  const rawLine = (body.match(DEPENDS_LINE_RE) || [])[1] || '';
  const depLine = rawLine.replace(DEPENDS_NOISE_RE, '').trim();
  const lists = [...depLine.matchAll(TASK_LIST_RE)].map((match) => match[1]);
  const numbers = lists.flatMap((list) =>
    [...list.matchAll(TASK_RANGE_RE)].flatMap(expandRange),
  );
  return [...new Set(numbers)];
};

const parseTasks = (text) => {
  const headings = [...text.matchAll(TASK_HEADING_RE)];
  return headings.map((heading, index) => {
    const body = taskBody(text, headings, index);
    return {
      n: Number(heading[1]),
      title: heading[2].trim(),
      depends: parseDepends(body),
      text: body.trim(),
    };
  });
};

const listTasks = (tasks) => {
  emit(tasks.map(({ n, title, depends }) => ({ n, title, depends })));
};

const showTask = (tasks, rawN) => {
  const n = Number(rawN);
  const task = tasks.find((item) => item.n === n);
  if (!task) {
    emitFailure({ ok: false, error: 'NO_TASK', n, total: tasks.length });
    return;
  }
  process.stdout.write(task.text + '\n');
};

// Task numbers counted as done: completed_tasks plus 1..last_completed_task.
const completedTasks = () => {
  const stateFile = findStateFile(process.cwd());
  const state = (stateFile ? readJson(stateFile) : null) || {};
  const impl = (state.phases || {}).implementation || {};
  const done = new Set(impl.completed_tasks || []);
  const lastDone = impl.last_completed_task || 0;
  for (let n = 1; n <= lastDone; n++) done.add(n);
  return done;
};

const selectBatch = (tasks, done, maxSize) => {
  const batch = [];
  for (const task of tasks) {
    if (batch.length >= maxSize) break;
    if (done.has(task.n)) continue;
    const isReady = task.depends.every(
      (dep) => done.has(dep) || batch.some((picked) => picked.n === dep),
    );
    if (isReady) batch.push(task);
  }
  return batch;
};

const emitNoBatch = (tasks, done) => {
  const remaining = tasks.filter((task) => !done.has(task.n)).map((t) => t.n);
  const note = remaining.length
    ? 'remaining tasks have unmet dependencies'
    : 'all tasks complete';
  emit({ ok: true, done: !remaining.length, remaining, note });
};

const showNextBatch = (tasks, flags) => {
  const done = completedTasks();
  const maxSize = Number(flags.size || DEFAULT_BATCH_SIZE);
  const batch = selectBatch(tasks, done, maxSize);
  if (!batch.length) {
    emitNoBatch(tasks, done);
    return;
  }
  const numbers = batch.map((task) => task.n).join(', ');
  process.stdout.write(`# Next batch: tasks ${numbers} of ${tasks.length}\n\n`);
  process.stdout.write(batch.map((task) => task.text).join('\n\n') + '\n');
};

const runAction = (tasks, args) => {
  const action = args._[0];
  if (action === 'list') return listTasks(tasks);
  if (action === 'task') return showTask(tasks, args._[1]);
  if (action === 'next-batch') return showNextBatch(tasks, args.flags);
  throw new UsageError(USAGE);
};

const run = (args) => {
  const flagFile = args.flags.file;
  const file = flagFile ? path.resolve(flagFile) : path.resolve('plan.md');
  const text = readText(file);
  if (!text) {
    emitFailure({ ok: false, error: 'NO_PLAN', file });
    return;
  }
  runAction(parseTasks(text), args);
};

module.exports = { run, parseTasks };