# JavaScript / TypeScript / Node.js Best Practices (Index)

> **When to load:** This file is now an index only — the content was split into the three
> focused modules below. Do not stop here: follow the link to the module that matches your
> task and Read that file instead. Each module explains not just WHAT to do, but WHY, so
> the principles apply even in situations not explicitly covered.

## Modules

| Module | What's inside | Load when |
|--------|---------------|-----------|
| [typescript-patterns.md](typescript-patterns.md) | Strict tsconfig, `unknown` over `any`, discriminated unions, type guards, generics, utility types, `as const` / template literal types | The task touches TypeScript type design, tsconfig, or type-level code |
| [nodejs-patterns.md](nodejs-patterns.md) | Async/await and typed error hierarchies, graceful shutdown, streams, worker threads, layered project structure, barrel exports, config validation, Repository/Factory/Strategy/Builder patterns, server-side security essentials (SQL injection, path traversal, dynamic-import allowlists) | The task is Node.js/server-side work — services, APIs, process lifecycle, project layout, or service design |
| [js-language-and-performance.md](js-language-and-performance.md) | ESM, `structuredClone`, `AbortController`, `??`/`?.`, promise combinators, `Map`/`Set`, event-loop and memory hygiene, lazy loading, caching, data-structure choice, debounce/throttle/retry/pagination, complexity guidance, quick reference card | The task involves language-feature choices, performance tuning, or algorithmic decisions |

## Related

- [security-patterns.md](security-patterns.md) — the full security reference (input
  validation, secrets, supply chain, logging). The former Security section of this file
  was deduplicated against it; only server-side essentials remain in
  [nodejs-patterns.md](nodejs-patterns.md).
