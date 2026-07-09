# Redis — Caching & Beyond (Index)

> **When to load:** implementation / code-review agent, if the project uses Redis. This file is an index — the content is split into two focused modules; load the one that matches your task instead of this file.

Best practices for using Redis in Node.js/TypeScript applications.
Redis serves many roles: cache, session store, rate limiter, queue, pub/sub, and more.

## Modules

### [databases-redis-core.md](databases-redis-core.md)

Everyday Redis usage: connection management (ioredis, Cluster, Sentinel), key design and
data-type selection, caching patterns (cache-aside, write-through, invalidation, TTL,
stampede prevention), session management, security, graceful degradation / circuit breaker,
and testing.

**Load when:** implementing or reviewing caching, sessions, connection setup, or Redis
resilience — the default module for most Redis tasks.

### [databases-redis-advanced.md](databases-redis-advanced.md)

Specialized patterns: rate limiting internals (sliding window with sorted sets, token
bucket via Lua), reliable queues and BullMQ, pub/sub and Redis Streams, MULTI/EXEC
transactions, Lua scripting, distributed locks, and performance (pipelining, memory
optimization).

**Load when:** implementing or reviewing rate limiters, job queues, real-time messaging,
leaderboards/sorted sets, distributed locks, or Redis throughput optimizations.
