# Reference Index

Find the topic, then Grep the file for the section heading (or Read with an
offset) instead of reading the whole file. Line counts show what a full read costs.
All paths are under ${CLAUDE_PLUGIN_ROOT}/references/.

## Shared

| Topic                                                                        | File → section            |
|------------------------------------------------------------------------------|---------------------------|
| Rules every agent follows: user relay, git, state, missing tools, code graph, batching calls | shared/guardrails.md (87) |

## Writing code (implementation, review)

| Topic                                                                                                                                                            | File → section                                                                             |
|------------------------------------------------------------------------------------------------------------------------------------------------------------------|--------------------------------------------------------------------------------------------|
| Clean-code rules, self-review checklist, scaffolding, code style defaults, commit message, fix-mode outcomes                                                     | implementation/implementation-standards.md (218)                                           |
| TypeScript: strict mode, unknown vs any, discriminated unions, type guards, generics, utility types                                                              | implementation/typescript-patterns.md (226)                                                |
| DRY and its limits, KISS, YAGNI, SOLID, composition, Demeter, least astonishment, cohesion/coupling                                                              | implementation/design-principles.md (377)                                                  |
| Naming, functions, comments, classes, boundaries, simple design, code smells                                                                                     | implementation/clean-code-principles.md (309) → "9. Code Smells Quick Reference"           |
| Error classes, sync/async handling, DomainError, propagation, retry, process handlers, graceful shutdown                                                         | implementation/error-handling.md (143)                                                     |
| Formatting, naming, optimizations (stable object shapes, hot paths)                                                                                              | implementation/code-style.md (93)                                                          |
| GoF patterns — Factory, Builder, Adapter, Decorator, Proxy, Facade, Strategy, Observer, …                                                                        | implementation/gof-patterns.md (882) → ### {Pattern name}                                  |
| Map vs Object, Set vs Array, queue, circular buffer, BST                                                                                                         | implementation/data-structures.md (147)                                                    |
| Modern JS features, performance, algorithms                                                                                                                      | implementation/js-language-and-performance.md (543)                                        |
| Node.js project structure, server-side patterns, server security essentials                                                                                      | implementation/nodejs-patterns.md (673)                                                    |
| Auth and sessions, RBAC/ABAC, input validation, XSS, CSRF, SSRF, headers, rate limiting, prototype pollution, supply chain, crypto and secrets, error disclosure | implementation/security-patterns.md (881) → ## {N}. {Topic}; "Security Decision Checklist" |
| Express, Fastify, Hono, Next.js API routes, framework selection                                                                                                  | implementation/frameworks-web.md (771) → ## {N}. {Framework}                               |
| React components/hooks/forms, Next.js App Router, Vue 3, state management, frontend tests, accessibility                                                         | implementation/frameworks-frontend.md (785)                                                |
| SQL: pooling, schema design, transactions, security, testing                                                                                                     | implementation/databases-sql-core.md (711)                                                 |
| SQL: query optimization, N+1, indexing, migrations, retry                                                                                                        | implementation/databases-sql-performance.md (436)                                          |
| MongoDB / DynamoDB: connections, modeling, queries, indexes, transactions, migrations, security                                                                  | implementation/databases-nosql.md (991)                                                    |
| Redis: connections, key design, caching patterns, sessions, security, resilience                                                                                 | implementation/databases-redis-core.md (785) → "Quick Reference Card"                      |
| Redis: rate limiting, queues and jobs, pub/sub, transactions/Lua, performance                                                                                    | implementation/databases-redis-advanced.md (620)                                           |

## Testing

| Topic                                                                                                                                                    | File → section                                                              |
|----------------------------------------------------------------------------------------------------------------------------------------------------------|-----------------------------------------------------------------------------|
| Vitest config, vi mocks, matchers, hooks; test structure, naming, factories, mocking rules, assertion quality; unit/integration/E2E/edge-case/perf tests | testing/test-patterns.md (890) → ## {Topic}                                 |
| Strict TDD: red-green-refactor, iron law, exceptions                                                                                                     | testing/test-driven-development.md (386) — read in full when TDD mode is on |
| Testing mock behaviour, test-only prod methods, incomplete mocks, gate functions                                                                         | testing/testing-anti-patterns.md (315) → "Quick Reference", "Red Flags"     |

## Review

| Topic                                                                       | File → section                                               |
|-----------------------------------------------------------------------------|--------------------------------------------------------------|
| Deep checklists for the 18 review areas                                     | code-review/review-checklists.md (682) → ## Area {N}: {Name} |
| Reviewer method: calibration, read-only range, verdict (not the output shape) | code-review/reviewer-guidelines.md (179)                     |
| Handling feedback on a review: verify, push back, no performative agreement | code-review/review-reception.md (228)                        |
| How a review is requested (BASE/HEAD, context to pass)                      | code-review/requesting-review.md (99)                        |

The structure of review.md comes only from ${CLAUDE_PLUGIN_ROOT}/examples/review.example.md.

## Other phases

| Topic                                                                                                                                                                           | File → section                                                           |
|---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|--------------------------------------------------------------------------|
| Pre-mortem, inversion, role-play, assumption surfacing, diverge-converge                                                                                                        | brainstorm/creativity-techniques.md (213) → "Technique Selection Matrix" |
| Bug workflow, debugging strategies, flaky failures, differential debugging, root-cause categories, refactoring and performance investigation, dependency audit, evidence format | investigation/investigation-patterns.md (827) → ## {Topic}               |
| README, API docs, architecture, contributing, changelog, deployment templates                                                                                                   | documentation/doc-templates.md (595) → ## Doc {N}: {Name}                |