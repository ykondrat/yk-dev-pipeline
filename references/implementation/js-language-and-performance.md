# JavaScript Language & Performance

> **When to load:** Load in the implementation or code-review agent for any JS/TS coding task that involves language-feature choices (ESM, promises, collections), performance work (event loop, memory, caching), or algorithmic decisions (data structures, complexity, retry/pagination patterns).
> **See also:** [typescript-patterns.md](typescript-patterns.md) — type-level patterns for TypeScript code. [nodejs-patterns.md](nodejs-patterns.md) — Node.js runtime patterns (worker threads, streams), project structure, and design patterns.

## Table of Contents
- [Modern JavaScript](#modern-javascript)
- [Performance](#performance)
- [Algorithms & Data Structures](#algorithms--data-structures)
- [Quick Reference Card](#quick-reference-card)

## Modern JavaScript

### ESM — Use It by Default

```json
// package.json
{
  "type": "module"
}
```

```typescript
// ✅ Named imports — tree-shakeable, explicit
import { readFile, writeFile } from 'node:fs/promises';

// ✅ Use node: protocol for built-in modules — disambiguates from npm packages
import { join } from 'node:path';
import { setTimeout } from 'node:timers/promises';

// ✅ Dynamic import for conditional/lazy loading
const chalk = await import('chalk');
```

**Why:** ESM (ECMAScript Modules) is the standard module system for JavaScript. CJS
(`require`) is legacy. ESM enables static analysis for tree-shaking (removing unused code
from bundles), has cleaner semantics (no circular dependency footguns), and is the only
module system supported in browsers. The `node:` protocol explicitly marks built-in modules,
preventing confusion with npm packages that might share the same name.

### Structured Clone — Deep Copy Without Hacks

```typescript
// ❌ Bad — JSON round-trip loses dates, undefined, functions, Maps, Sets
const copy = JSON.parse(JSON.stringify(original));

// ❌ Bad — spread only does shallow copy
const copy = { ...original }; // nested objects are still references

// ✅ Good — true deep copy preserving types
const copy = structuredClone(original);
// Works with: Date, RegExp, Map, Set, ArrayBuffer, Error, etc.
// Does NOT work with: Functions, DOM nodes, Symbols
```

**Why:** `structuredClone` (available since Node 17) is the correct way to deep copy
objects. The JSON hack silently corrupts `Date` objects (become strings), drops `undefined`
values, `Map`/`Set` (become `{}`), and throws on circular references. Spread only copies
one level deep. `structuredClone` handles all built-in types correctly and supports
circular references.

### AbortController — Cancellable Operations

```typescript
// Timeout with cancellation
async function fetchWithTimeout(url: string, timeoutMs: number): Promise<Response> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(url, { signal: controller.signal });
    return response;
  } finally {
    clearTimeout(timeoutId);
  }
}

// Cancellable batch processing
async function processBatch(
  items: string[],
  signal?: AbortSignal
): Promise<Result[]> {
  const results: Result[] = [];

  for (const item of items) {
    signal?.throwIfAborted(); // Check before each item
    results.push(await processItem(item));
  }

  return results;
}

// Usage — cancel on shutdown
const controller = new AbortController();
process.on('SIGTERM', () => controller.abort());

await processBatch(items, controller.signal);
```

**Why:** `AbortController` is the standard mechanism for cancelling async operations in
JavaScript. It works with `fetch`, Node.js streams, and any custom async code. Without
cancellation, long-running operations continue consuming resources after the result is no
longer needed (e.g., the user navigated away, the request timed out, the process is
shutting down). Pass `AbortSignal` into any function that might run for a while.

### Optional Chaining & Nullish Coalescing — Safe Access

```typescript
// Optional chaining — short-circuit on null/undefined
const city = user?.address?.city; // undefined if any step is nullish

// Nullish coalescing — default only for null/undefined (NOT for 0, '', false)
const port = config.port ?? 3000; // uses 3000 only if port is null/undefined
const name = user.name ?? 'Anonymous';

// ❌ Bad — || treats 0, '', false as falsy
const port = config.port || 3000; // port 0 becomes 3000!
const verbose = options.verbose || true; // can never be false!

// Optional chaining with method calls
const result = api?.getData?.();

// Optional chaining with bracket access
const value = data?.[dynamicKey];
```

**Why:** Optional chaining eliminates verbose null-check chains. Nullish coalescing (`??`)
is the correct default operator for most cases — `||` was the old workaround but it treats
all falsy values (0, empty string, false) as "missing," which is usually wrong. The rule:
use `??` unless you specifically want to replace ALL falsy values.

### Promise Combinators — Concurrent Operations

```typescript
// Promise.all — fail fast, all must succeed
const [users, posts, settings] = await Promise.all([
  fetchUsers(),
  fetchPosts(),
  fetchSettings(),
]);

// Promise.allSettled — get results of all, even if some fail
const results = await Promise.allSettled([
  fetchUsers(),
  fetchPosts(),
  fetchSettings(),
]);

for (const result of results) {
  if (result.status === 'fulfilled') {
    processData(result.value);
  } else {
    logger.warn('Fetch failed', { reason: result.reason });
  }
}

// Promise.race — first to resolve/reject wins (useful for timeouts)
const data = await Promise.race([
  fetchData(),
  timeout(5000), // rejects after 5s
]);

// Promise.any — first to succeed wins (ignores rejections)
const fastest = await Promise.any([
  fetchFromPrimary(),
  fetchFromFallback(),
  fetchFromCache(),
]);
```

**Why:** Sequential `await` is a common performance mistake. If three API calls are
independent, running them sequentially takes 3x as long as running them concurrently
with `Promise.all`. Choose the combinator based on your requirements: `all` when every
result is needed, `allSettled` when partial results are acceptable, `race` for timeouts,
`any` for fallback strategies.

### Using `Map` and `Set` Over Plain Objects

```typescript
// ❌ Bad — objects as maps have footguns
const cache: Record<string, Data> = {};
cache['constructor']; // returns Object.constructor, not undefined!
cache['__proto__'];   // prototype pollution risk

// ✅ Good — Map is purpose-built for key-value storage
const cache = new Map<string, Data>();
cache.set('key', data);
cache.get('key');
cache.has('key');
cache.delete('key');
cache.size; // O(1), not Object.keys(obj).length

// ✅ Set for unique collections
const uniqueIds = new Set<string>();
uniqueIds.add(id);
uniqueIds.has(id); // O(1) lookup vs array.includes O(n)
```

**Why:** Plain objects inherit from `Object.prototype`, which means keys like `constructor`,
`toString`, `__proto__` collide with inherited properties. `Map` has no inherited keys,
preserves insertion order, has O(1) `.size`, and supports any key type (not just strings).
`Set` is O(1) for `has`/`add`/`delete`, while `Array.includes` is O(n). Use `Map`/`Set`
whenever you need a collection; use plain objects for structured data with known keys.

---

## Performance

### Event Loop — Don't Block It

```typescript
// ❌ Bad — blocks the event loop for the duration of the computation
function fibonacci(n: number): number {
  if (n <= 1) return n;
  return fibonacci(n - 1) + fibonacci(n - 2);
}

app.get('/fib/:n', (req, res) => {
  res.json({ result: fibonacci(Number(req.params.n)) }); // blocks ALL requests
});

// ✅ Good — break computation into chunks
async function fibonacciAsync(n: number): Promise<number> {
  if (n <= 1) return n;

  // Yield to event loop periodically
  if (n % 10 === 0) {
    await new Promise(resolve => setImmediate(resolve));
  }

  return await fibonacciAsync(n - 1) + await fibonacciAsync(n - 2);
}

// ✅ Better — use worker threads for truly heavy computation
// (See nodejs-patterns.md → Worker Threads section)
```

**Why:** Node.js processes all I/O callbacks, timers, and request handlers on a single
thread (the event loop). If one handler blocks for 500ms with synchronous computation,
ALL other requests wait 500ms. Even 50ms of blocking is noticeable under load. For
CPU-heavy work: use worker threads, break into chunks with `setImmediate`, or use
streaming/incremental algorithms.

### Memory — Avoid Leaks, Manage Growth

```typescript
// ❌ Memory leak — unbounded cache
const cache: Map<string, Data> = new Map();
function getCached(key: string, fetcher: () => Promise<Data>): Promise<Data> {
  if (cache.has(key)) return Promise.resolve(cache.get(key)!);
  return fetcher().then(data => { cache.set(key, data); return data; });
}
// Cache grows forever, eventually OOM

// ✅ Bounded cache with LRU eviction
class LRUCache<K, V> {
  private cache = new Map<K, V>();

  constructor(private maxSize: number) {}

  get(key: K): V | undefined {
    const value = this.cache.get(key);
    if (value !== undefined) {
      // Move to end (most recently used)
      this.cache.delete(key);
      this.cache.set(key, value);
    }
    return value;
  }

  set(key: K, value: V): void {
    this.cache.delete(key); // remove if exists (refresh position)
    this.cache.set(key, value);
    if (this.cache.size > this.maxSize) {
      // Delete oldest (first entry)
      const oldest = this.cache.keys().next().value;
      if (oldest !== undefined) this.cache.delete(oldest);
    }
  }
}

// ✅ WeakMap/WeakRef for metadata that shouldn't prevent GC
const metadata = new WeakMap<object, Metadata>();
```

**Why:** Memory leaks in Node.js are insidious — the process slowly consumes more memory
until it's killed by the OS or OOM killer. Common sources: unbounded caches, event listener
accumulation, closures capturing large objects, and global state that grows with requests.
Always bound any collection that grows with usage. `WeakMap`/`WeakRef` are useful for
metadata attached to objects — they don't prevent garbage collection.

### Lazy Loading and Code Splitting

```typescript
// ✅ Dynamic import for features used conditionally
async function generatePDF(data: ReportData) {
  // puppeteer is huge — only load when needed
  const { default: puppeteer } = await import('puppeteer');
  const browser = await puppeteer.launch();
  // ...
}

// ✅ Lazy initialization pattern
class DatabasePool {
  private pool: Pool | null = null;

  async getPool(): Promise<Pool> {
    if (!this.pool) {
      const { createPool } = await import('mysql2/promise');
      this.pool = createPool(this.config);
    }
    return this.pool;
  }
}
```

**Why:** Not everything needs to be loaded at startup. Large dependencies (PDF generators,
image processors, ML libraries) increase startup time and memory usage even if they're
rarely used. Dynamic `import()` loads modules on demand. This is especially important for
serverless functions where cold start time directly affects user experience, and for CLI
tools where most commands don't need most dependencies.

### Caching Strategies

```typescript
// In-memory caching with TTL
class TTLCache<K, V> {
  private cache = new Map<K, { value: V; expiresAt: number }>();

  get(key: K): V | undefined {
    const entry = this.cache.get(key);
    if (!entry) return undefined;
    if (Date.now() > entry.expiresAt) {
      this.cache.delete(key);
      return undefined;
    }
    return entry.value;
  }

  set(key: K, value: V, ttlMs: number): void {
    this.cache.set(key, { value, expiresAt: Date.now() + ttlMs });
  }
}

// Memoization for pure functions
function memoize<Args extends unknown[], Result>(
  fn: (...args: Args) => Result,
  keyFn: (...args: Args) => string = (...args) => JSON.stringify(args)
): (...args: Args) => Result {
  const cache = new Map<string, Result>();
  return (...args: Args) => {
    const key = keyFn(...args);
    if (cache.has(key)) return cache.get(key)!;
    const result = fn(...args);
    cache.set(key, result);
    return result;
  };
}
```

**Why:** Caching avoids redundant computation and I/O. TTL (time-to-live) caches are
appropriate for data that changes periodically (API responses, config). Memoization is
appropriate for pure functions (same inputs always produce same outputs). Always consider:
what's the cache invalidation strategy? How much memory can the cache use? What happens
on cache miss? The hardest part of caching is knowing when the cache is stale.

---

## Algorithms & Data Structures

### Choose the Right Data Structure

| Need | Use | Why |
|------|-----|-----|
| Key-value storage | `Map<K, V>` | O(1) get/set, any key type, no prototype issues |
| Unique values | `Set<T>` | O(1) has/add/delete, auto-dedup |
| Ordered unique values | Sorted array + binary search | O(log n) search, O(n) insert |
| FIFO queue | Array with `shift()`/`push()`, or linked list for perf | Array is fine for small queues; linked list for large |
| LIFO stack | Array with `pop()`/`push()` | O(1) operations |
| Priority queue | Sorted insert or heap implementation | When items have priority ordering |
| Frequent lookups by multiple keys | Multiple `Map` instances indexing same data | Trade memory for O(1) multi-key lookup |

### Common Algorithmic Patterns

**Debounce — batch rapid calls**
```typescript
function debounce<T extends (...args: unknown[]) => void>(
  fn: T,
  delayMs: number
): (...args: Parameters<T>) => void {
  let timeoutId: ReturnType<typeof setTimeout>;
  return (...args) => {
    clearTimeout(timeoutId);
    timeoutId = setTimeout(() => fn(...args), delayMs);
  };
}
```

**Throttle — limit call frequency**
```typescript
function throttle<T extends (...args: unknown[]) => void>(
  fn: T,
  intervalMs: number
): (...args: Parameters<T>) => void {
  let lastCall = 0;
  return (...args) => {
    const now = Date.now();
    if (now - lastCall >= intervalMs) {
      lastCall = now;
      fn(...args);
    }
  };
}
```

**Retry with exponential backoff**
```typescript
async function retry<T>(
  fn: () => Promise<T>,
  options: {
    maxRetries?: number;
    baseDelayMs?: number;
    maxDelayMs?: number;
    shouldRetry?: (error: unknown) => boolean;
  } = {}
): Promise<T> {
  const {
    maxRetries = 3,
    baseDelayMs = 1000,
    maxDelayMs = 30000,
    shouldRetry = () => true,
  } = options;

  let lastError: unknown;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (error) {
      lastError = error;
      if (attempt === maxRetries || !shouldRetry(error)) throw error;

      const delay = Math.min(baseDelayMs * 2 ** attempt, maxDelayMs);
      const jitter = delay * (0.5 + Math.random() * 0.5); // prevent thundering herd
      await new Promise(resolve => setTimeout(resolve, jitter));
    }
  }

  throw lastError;
}
```

**Batch processing — process N items at a time**
```typescript
async function processBatch<T, R>(
  items: T[],
  processor: (item: T) => Promise<R>,
  concurrency: number = 5
): Promise<R[]> {
  const results: R[] = [];

  for (let i = 0; i < items.length; i += concurrency) {
    const batch = items.slice(i, i + concurrency);
    const batchResults = await Promise.all(batch.map(processor));
    results.push(...batchResults);
  }

  return results;
}
```

**Pagination — cursor-based (preferred over offset)**
```typescript
interface PaginatedResult<T> {
  items: T[];
  cursor: string | null; // null means no more pages
}

async function paginatedQuery<T extends { id: string }>(
  query: (cursor: string | null, limit: number) => Promise<T[]>,
  limit: number = 20,
  cursor: string | null = null
): Promise<PaginatedResult<T>> {
  // Fetch one extra to check if there are more
  const items = await query(cursor, limit + 1);
  const hasMore = items.length > limit;
  const page = hasMore ? items.slice(0, limit) : items;

  return {
    items: page,
    cursor: hasMore ? page[page.length - 1].id : null,
  };
}
```

**Why cursor-based over offset?** Offset pagination (`OFFSET 100 LIMIT 20`) has two
problems: (1) performance degrades linearly — the database must scan and skip all offset
rows, (2) inserting/deleting items causes pages to shift, showing duplicates or skipping
items. Cursor-based pagination (`WHERE id > $cursor LIMIT 20`) is O(1) regardless of
page depth and stable under concurrent modifications.

### Complexity Awareness

When choosing approaches, consider the scale:

| Data size | Acceptable complexity | Example |
|-----------|----------------------|---------|
| < 100 items | O(n²) is fine | Nested loops, bubble sort |
| 100 - 10K | O(n log n) preferred | Use .sort(), Map/Set for lookups |
| 10K - 1M | O(n) or O(n log n) required | Streaming, indexed lookups |
| > 1M | O(n) with streaming | Process in chunks, use database |

**Practical rules:**
- If you're calling `.find()` or `.includes()` inside a loop, you likely have O(n²). Convert
  the search target to a `Set` or `Map` for O(n) total.
- If you're sorting, then searching, consider whether a single `Map` construction would be faster.
- If data fits in memory, in-memory operations are always faster than database queries.
- If data doesn't fit in memory, stream it — don't try to load it all at once.

---

## Quick Reference Card

**Always do:**
- `strict: true` in tsconfig
- Validate input at boundaries with schemas (Zod)
- Use `Map`/`Set` over plain objects for collections
- Handle errors with typed error classes
- Use `async`/`await`, never raw `.then()` chains
- Use `??` (nullish coalescing), not `||` for defaults
- Use `node:` protocol for built-in imports
- Bound all caches and growing collections
- Parameterize all queries

**Never do:**
- Use `any` (use `unknown` + narrowing)
- Hardcode secrets
- Concatenate user input into queries or commands
- Block the event loop with synchronous computation
- Swallow errors silently (`catch {}` or `catch (e) { /* ignore */ }`)
- Use `eval()` or `new Function()` with user input
- Trust client-side validation alone
- Use `var` (use `const` by default, `let` when needed)
