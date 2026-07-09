# Redis — Advanced Patterns

> **When to load:** Load in the implementation agent when building rate limiters, job queues, pub/sub or streams-based messaging, leaderboards/sorted sets, Lua scripts, distributed locks, or when optimizing Redis throughput. Also useful to the code-review agent when reviewing concurrency/atomicity of Redis code.
> **See also:** [databases-redis-core.md](databases-redis-core.md) — everyday usage: connections, key design, caching, sessions, security, resilience, testing.

## Table of Contents

- [1. Rate Limiting](#1-rate-limiting)
- [2. Queues & Job Processing](#2-queues--job-processing)
- [3. Pub/Sub & Real-Time](#3-pubsub--real-time)
- [4. Transactions & Atomicity](#4-transactions--atomicity)
- [5. Performance](#5-performance)

---

## 1. Rate Limiting

### Sliding Window Rate Limiter

```typescript
// More accurate than fixed window — prevents burst at window boundaries

async function checkRateLimit(
  identifier: string,    // IP address, user ID, API key
  endpoint: string,
  limit: number,         // max requests
  windowMs: number       // time window in ms
): Promise<{ allowed: boolean; remaining: number; resetMs: number }> {
  const key = KEYS.rateLimit(identifier, endpoint);
  const now = Date.now();
  const windowStart = now - windowMs;

  // Atomic pipeline: remove expired, add new, count, set expiry
  const multi = redis.multi();
  multi.zremrangebyscore(key, '-inf', windowStart);
  multi.zadd(key, now, `${now}:${Math.random()}`);
  multi.zcard(key);
  multi.pexpire(key, windowMs);

  const results = await multi.exec();
  const requestCount = results?.[2]?.[1] as number;

  return {
    allowed: requestCount <= limit,
    remaining: Math.max(0, limit - requestCount),
    resetMs: windowMs,
  };
}

// Express/Fastify middleware
async function rateLimitMiddleware(req: Request, res: Response, next: NextFunction) {
  const result = await checkRateLimit(req.ip ?? 'unknown', req.path, 100, 60_000);

  res.set({
    'X-RateLimit-Limit': '100',
    'X-RateLimit-Remaining': String(result.remaining),
    'X-RateLimit-Reset': String(Math.ceil(result.resetMs / 1000)),
  });

  if (!result.allowed) {
    return res.status(429).json({
      error: 'RATE_LIMITED',
      message: 'Too many requests, please try again later',
      retryAfter: Math.ceil(result.resetMs / 1000),
    });
  }

  next();
}
```

### Token Bucket (for API rate limiting)

```typescript
// Allows bursts up to bucket size, refills at steady rate.
// Uses Lua script for atomicity — entire operation runs on Redis server.

const TOKEN_BUCKET_SCRIPT = `
  local key = KEYS[1]
  local max = tonumber(ARGV[1])
  local rate = tonumber(ARGV[2])
  local required = tonumber(ARGV[3])
  local now = tonumber(ARGV[4])

  local data = redis.call('HMGET', key, 'tokens', 'last_refill')
  local tokens = tonumber(data[1]) or max
  local lastRefill = tonumber(data[2]) or now

  -- Refill tokens based on elapsed time
  local elapsed = now - lastRefill
  tokens = math.min(max, tokens + (elapsed * rate / 1000))

  if tokens >= required then
    tokens = tokens - required
    redis.call('HMSET', key, 'tokens', tokens, 'last_refill', now)
    redis.call('PEXPIRE', key, math.ceil(max / rate * 1000) + 1000)
    return 1
  end

  redis.call('HMSET', key, 'tokens', tokens, 'last_refill', now)
  redis.call('PEXPIRE', key, math.ceil(max / rate * 1000) + 1000)
  return 0
`;

async function tokenBucket(
  key: string,
  maxTokens: number,
  refillRate: number,       // tokens per second
  tokensRequired: number = 1
): Promise<boolean> {
  const result = await redis.eval(
    TOKEN_BUCKET_SCRIPT, 1, key,
    maxTokens, refillRate, tokensRequired, Date.now()
  );
  return result === 1;
}

// Usage
const allowed = await tokenBucket('api:user:123', 60, 1); // 60 burst, 1/sec refill
```

**Why Lua scripts for rate limiting:** Rate limiting involves read-modify-write operations
(check count, increment, compare to limit). Without atomicity, two concurrent requests can
both read count=99, both increment to 100, and both pass a limit of 100 — allowing 101
requests. Lua scripts execute atomically on the Redis server, preventing this race condition.

---

## 2. Queues & Job Processing

### Simple Reliable Queue

```typescript
// Producer — add jobs to queue
interface Job<T = unknown> {
  id: string;
  data: T;
  createdAt: number;
  attempts: number;
}

async function enqueueJob<T>(queueName: string, data: T): Promise<string> {
  const job: Job<T> = {
    id: crypto.randomUUID(),
    data,
    createdAt: Date.now(),
    attempts: 0,
  };

  await redis.lpush(KEYS.queue(queueName), JSON.stringify(job));
  return job.id;
}

// Consumer — reliable processing with BRPOPLPUSH
async function processQueue<T>(
  queueName: string,
  handler: (data: T) => Promise<void>,
  options: { concurrency?: number; maxRetries?: number } = {}
): Promise<void> {
  const { maxRetries = 3 } = options;
  const sourceKey = KEYS.queue(queueName);
  const processingKey = KEYS.queueProcessing(queueName);
  const failedKey = KEYS.queueFailed(queueName);

  while (true) {
    // Block until a job is available (5s timeout, then re-check)
    const jobStr = await redis.brpoplpush(sourceKey, processingKey, 5);
    if (!jobStr) continue;

    const job = JSON.parse(jobStr) as Job<T>;
    job.attempts++;

    try {
      await handler(job.data);
      // Success — remove from processing list
      await redis.lrem(processingKey, 1, jobStr);
    } catch (error) {
      logger.error('Job processing failed', {
        jobId: job.id,
        attempt: job.attempts,
        error,
      });

      // Remove from processing
      await redis.lrem(processingKey, 1, jobStr);

      if (job.attempts < maxRetries) {
        // Re-enqueue with updated attempt count
        await redis.lpush(sourceKey, JSON.stringify(job));
      } else {
        // Max retries exceeded — move to dead letter queue
        await redis.lpush(failedKey, JSON.stringify({
          ...job,
          failedAt: Date.now(),
          lastError: error instanceof Error ? error.message : String(error),
        }));
        logger.error('Job moved to dead letter queue', { jobId: job.id });
      }
    }
  }
}
```

**Why BRPOPLPUSH:** Without it, if your worker crashes after popping a job but before
completing it, the job is lost. BRPOPLPUSH atomically moves the job to a "processing"
list. If the worker crashes, the job stays in the processing list and can be recovered
by a cleanup process.

### Stalled Job Recovery

```typescript
// Periodically check for jobs stuck in processing
async function recoverStalledJobs(queueName: string, stallTimeoutMs: number = 60_000) {
  const processingKey = KEYS.queueProcessing(queueName);
  const sourceKey = KEYS.queue(queueName);

  const jobs = await redis.lrange(processingKey, 0, -1);

  for (const jobStr of jobs) {
    const job = JSON.parse(jobStr) as Job;
    const age = Date.now() - job.createdAt;

    if (age > stallTimeoutMs) {
      logger.warn('Recovering stalled job', { jobId: job.id, ageMs: age });
      await redis.lrem(processingKey, 1, jobStr);
      await redis.rpush(sourceKey, jobStr); // Re-enqueue
    }
  }
}

// Run recovery periodically
setInterval(() => recoverStalledJobs('emails'), 30_000);
```

### For Production: Use BullMQ

```typescript
// For serious job processing, use BullMQ instead of rolling your own
import { Queue, Worker } from 'bullmq';

const emailQueue = new Queue('emails', {
  connection: { host: 'localhost', port: 6379 },
  defaultJobOptions: {
    attempts: 3,
    backoff: { type: 'exponential', delay: 1000 },
    removeOnComplete: 1000, // Keep last 1000 completed jobs
    removeOnFail: 5000,     // Keep last 5000 failed jobs
  },
});

// Add jobs
await emailQueue.add('welcome', { userId: '123', template: 'welcome' });
await emailQueue.add('digest', { userId: '123' }, {
  delay: 60_000,              // Delay 1 minute
  priority: 1,                // Higher priority
});

// Repeatable jobs (cron)
await emailQueue.add('daily-digest', {}, {
  repeat: { pattern: '0 9 * * *' }, // Every day at 9 AM
});

// Process jobs
const worker = new Worker('emails', async (job) => {
  switch (job.name) {
    case 'welcome':
      await sendWelcomeEmail(job.data.userId, job.data.template);
      break;
    case 'digest':
      await sendDigest(job.data.userId);
      break;
  }
}, {
  connection: { host: 'localhost', port: 6379 },
  concurrency: 5,
  limiter: { max: 10, duration: 1000 }, // Max 10 jobs per second
});

worker.on('completed', (job) => logger.info(`Job ${job.id} completed`));
worker.on('failed', (job, err) => logger.error(`Job ${job?.id} failed`, { err }));
```

**Why BullMQ over custom:** BullMQ handles everything you'd need to build yourself:
retries with backoff, delayed jobs, repeatable jobs, rate limiting, concurrency control,
stalled job recovery, priority queues, job progress tracking, and a dashboard (Bull Board).
For anything beyond simple fire-and-forget, use BullMQ.

---

## 3. Pub/Sub & Real-Time

### Basic Pub/Sub

```typescript
// Subscriber — dedicated connection (pub/sub blocks the connection)
const subscriber = new Redis({
  host: process.env.REDIS_HOST,
  port: Number(process.env.REDIS_PORT),
});

// Publisher — use the main connection
const publisher = redis;

// Subscribe to channels
await subscriber.subscribe('notifications', 'chat');

subscriber.on('message', (channel, message) => {
  const data = JSON.parse(message);

  switch (channel) {
    case 'notifications':
      handleNotification(data);
      break;
    case 'chat':
      handleChatMessage(data);
      break;
  }
});

// Pattern subscribe (wildcard)
await subscriber.psubscribe('events:*');

subscriber.on('pmessage', (pattern, channel, message) => {
  // pattern: 'events:*'
  // channel: 'events:user:created'
  const data = JSON.parse(message);
  handleEvent(channel, data);
});

// Publish
await publisher.publish('notifications', JSON.stringify({
  type: 'new_message',
  userId: '123',
  content: 'Hello!',
}));
```

**Important:** A Redis connection in subscribe mode can ONLY receive messages — it cannot
run other commands. Always use a separate connection for subscribers. Also, Redis pub/sub
is fire-and-forget — if no subscriber is listening when a message is published, it's lost.
For guaranteed delivery, use Redis Streams instead.

### Redis Streams (Reliable Messaging)

```typescript
// Streams provide persistent, consumer-group-based messaging.
// Unlike pub/sub, messages are stored and can be replayed.

// Producer
async function publishEvent(streamKey: string, event: Record<string, string>) {
  await redis.xadd(streamKey, '*', ...Object.entries(event).flat());
  // '*' = auto-generate ID (timestamp-based)
}

await publishEvent('stream:orders', {
  type: 'order_created',
  orderId: '456',
  userId: '123',
  total: '99.99',
});

// Consumer group setup (run once)
try {
  await redis.xgroup('CREATE', 'stream:orders', 'order-processors', '0', 'MKSTREAM');
} catch (err) {
  // Group already exists — that's fine
}

// Consumer — read from consumer group
async function consumeStream(
  streamKey: string,
  groupName: string,
  consumerName: string,
  handler: (id: string, fields: Record<string, string>) => Promise<void>
): Promise<void> {
  while (true) {
    const results = await redis.xreadgroup(
      'GROUP', groupName, consumerName,
      'COUNT', 10,
      'BLOCK', 5000, // Block for 5s waiting for messages
      'STREAMS', streamKey, '>' // '>' means only new messages
    );

    if (!results) continue;

    for (const [, messages] of results) {
      for (const [id, fields] of messages) {
        try {
          // Convert flat array to object
          const data: Record<string, string> = {};
          for (let i = 0; i < fields.length; i += 2) {
            data[fields[i]] = fields[i + 1];
          }

          await handler(id, data);

          // Acknowledge — message processed successfully
          await redis.xack(streamKey, groupName, id);
        } catch (error) {
          logger.error('Stream message processing failed', { id, error });
          // Don't ACK — message will be re-delivered to another consumer
        }
      }
    }
  }
}
```

**Why Streams over Pub/Sub:** Streams persist messages, support consumer groups (multiple
consumers sharing the workload), track acknowledgments (unacknowledged messages are
re-delivered), and allow replaying from any point in history. Use Pub/Sub for ephemeral
notifications; use Streams for anything that needs reliability.

---

## 4. Transactions & Atomicity

### MULTI/EXEC Transactions

```typescript
// MULTI/EXEC groups commands into an atomic batch
// All commands execute together — no other client can interleave

async function transferCredits(fromId: string, toId: string, amount: number) {
  const fromKey = `user:${fromId}:credits`;
  const toKey = `user:${toId}:credits`;

  // WATCH for optimistic locking — abort if key changes before EXEC
  await redis.watch(fromKey);

  const balance = Number(await redis.get(fromKey)) || 0;
  if (balance < amount) {
    await redis.unwatch();
    throw new InsufficientFundsError(fromId, amount);
  }

  const multi = redis.multi();
  multi.decrby(fromKey, amount);
  multi.incrby(toKey, amount);

  const results = await multi.exec();

  if (!results) {
    // Transaction aborted — another client modified the watched key
    throw new ConflictError('Credits were modified concurrently, please retry');
  }
}
```

### Lua Scripts for Complex Atomicity

```typescript
// Lua scripts run atomically on the Redis server — more powerful than MULTI/EXEC

// Example: Atomic "get if exists, set if not" with custom logic
const CONDITIONAL_SET_SCRIPT = `
  local key = KEYS[1]
  local newValue = ARGV[1]
  local maxAge = tonumber(ARGV[2])

  local existing = redis.call('GET', key)
  if existing then
    local data = cjson.decode(existing)
    local age = tonumber(ARGV[3]) - data.timestamp
    if age < maxAge then
      return existing  -- Still fresh, return existing
    end
  end

  -- Set new value
  redis.call('SET', key, newValue, 'EX', maxAge)
  return newValue
`;

async function getOrSetFresh(
  key: string,
  value: unknown,
  maxAgeSeconds: number
): Promise<unknown> {
  const serialized = JSON.stringify({ data: value, timestamp: Date.now() / 1000 });
  const result = await redis.eval(
    CONDITIONAL_SET_SCRIPT, 1, key,
    serialized, maxAgeSeconds, Date.now() / 1000
  );
  return JSON.parse(result as string).data;
}
```

### Distributed Locks

```typescript
// Redlock algorithm for distributed locking across Redis instances

async function acquireLock(
  resource: string,
  ttlMs: number = 10_000
): Promise<{ lockId: string; release: () => Promise<void> } | null> {
  const lockKey = KEYS.lock(resource);
  const lockId = crypto.randomUUID();

  // SET NX (only if not exists) with TTL
  const acquired = await redis.set(lockKey, lockId, 'PX', ttlMs, 'NX');

  if (!acquired) return null;

  // Return lock with release function
  return {
    lockId,
    release: async () => {
      // Only release if we still own the lock (Lua for atomicity)
      await redis.eval(
        `if redis.call("get", KEYS[1]) == ARGV[1] then
           return redis.call("del", KEYS[1])
         else
           return 0
         end`,
        1, lockKey, lockId
      );
    },
  };
}

// Usage
async function processExclusively(resourceId: string) {
  const lock = await acquireLock(`process:${resourceId}`, 30_000);

  if (!lock) {
    throw new ConflictError('Resource is being processed by another worker');
  }

  try {
    await doExpensiveWork(resourceId);
  } finally {
    await lock.release(); // Always release, even on error
  }
}
```

**Why the Lua release script:** Without it, a slow worker could: (1) acquire lock, (2) take
longer than TTL, (3) lock expires, (4) another worker acquires the lock, (5) first worker
finishes and deletes the NEW lock. The Lua script checks that we still own the lock before
deleting it, preventing this race condition.

---

## 5. Performance

### Pipelining — Batch Commands

```typescript
// ❌ Slow — each command is a separate round trip
for (const userId of userIds) {
  await redis.get(`cache:user:${userId}`); // N round trips
}

// ✅ Fast — pipeline sends all commands in one round trip
const pipeline = redis.pipeline();
for (const userId of userIds) {
  pipeline.get(`cache:user:${userId}`);
}
const results = await pipeline.exec();
// results: [[null, 'value1'], [null, 'value2'], ...]
// Each entry: [error, result]

const users = results
  ?.filter(([err, val]) => !err && val)
  .map(([, val]) => JSON.parse(val as string) as User) ?? [];
```

**Why pipelining:** Without pipelining, each command requires a full network round trip
(send command → wait → receive response). With 100 commands at 1ms latency, that's 100ms.
Pipelining batches all commands into a single write, then reads all responses together —
100 commands at ~2ms total. Use pipelining whenever you have 3+ independent commands.

### Memory Optimization

```typescript
// 1. Use appropriate data types
// Hashes with < 128 fields and < 64 byte values use ziplist (very compact)
// Set hash-max-ziplist-entries 128
// Set hash-max-ziplist-value 64

// 2. Use short key names in high-volume scenarios
// Instead of 'application:user:profile:cache:' use 'u:p:'
// (Only worth it at millions of keys)

// 3. Set TTLs on everything — prevent unbounded growth
await redis.set(key, value, 'EX', ttl); // Always set expiry

// 4. Use SCAN to find and clean up keyspace
async function analyzeKeyspace(): Promise<Record<string, number>> {
  const prefixCounts: Record<string, number> = {};
  let cursor = '0';

  do {
    const [nextCursor, keys] = await redis.scan(cursor, 'COUNT', 1000);
    cursor = nextCursor;

    for (const key of keys) {
      const prefix = key.split(':').slice(0, 2).join(':');
      prefixCounts[prefix] = (prefixCounts[prefix] || 0) + 1;
    }
  } while (cursor !== '0');

  return prefixCounts;
}

// 5. Monitor memory usage
// redis-cli INFO memory
// redis-cli MEMORY USAGE key_name
```

### Connection Pooling Notes

ioredis uses a single connection by default, which is sufficient for most applications
because Redis commands are pipelined. You only need multiple connections for:

- **Pub/Sub subscribers** (dedicated connection required)
- **Blocking commands** (BRPOP, BLPOP — blocks the connection)
- **Very high throughput** (>50k commands/sec — use cluster mode instead)
