# SQL Databases — Performance & Scaling

> **When to load:** Load in the implementation agent when optimizing queries (N+1, pagination, bulk operations), designing indexes, writing migrations, or adding retry logic for transient database failures. Also useful to the code-review agent when reviewing changes for query-performance regressions or unsafe migrations.
> **See also:** [databases-sql-core.md](databases-sql-core.md) — schema design, connection pooling, transactions, ORMs/query builders, security, testing.

## Table of Contents

- [1. Query Patterns & Optimization](#1-query-patterns--optimization)
- [2. Indexing Strategies](#2-indexing-strategies)
- [3. Migrations](#3-migrations)
- [4. Error Handling & Retry Logic](#4-error-handling--retry-logic)

---

## 1. Query Patterns & Optimization

### N+1 Problem — The Most Common Performance Killer

```typescript
// ❌ N+1 — 1 query for posts + N queries for authors
const posts = await prisma.post.findMany();
for (const post of posts) {
  const author = await prisma.user.findUnique({
    where: { id: post.authorId },
  });
  // This runs a separate query for EACH post
}

// ✅ Prisma — use include for eager loading
const posts = await prisma.post.findMany({
  include: { author: true }, // Single JOIN query
});

// ✅ Drizzle — explicit join
const posts = await db.select()
  .from(schema.posts)
  .leftJoin(schema.users, eq(schema.posts.authorId, schema.users.id));

// ✅ Raw SQL — explicit JOIN
const result = await pool.query(`
  SELECT p.*, u.name as author_name, u.email as author_email
  FROM posts p
  LEFT JOIN users u ON p.author_id = u.id
  WHERE p.published = true
  ORDER BY p.created_at DESC
  LIMIT $1 OFFSET $2
`, [limit, offset]);
```

**Why this matters:** N+1 queries turn a single page load into 101 database round trips
(1 for the list + 100 for each item's related data). Each round trip has network latency,
query parsing, and execution overhead. A single JOIN does the same work in one round trip.
Always check for N+1 queries by enabling query logging in development.

### Select Only What You Need

```typescript
// ❌ Bad — fetches all columns including password hash
const users = await prisma.user.findMany();

// ✅ Good — only the fields you need
const users = await prisma.user.findMany({
  select: {
    id: true,
    name: true,
    email: true,
    // password deliberately excluded
  },
});

// ✅ Drizzle — pick specific columns
const users = await db.select({
  id: schema.users.id,
  name: schema.users.name,
  email: schema.users.email,
}).from(schema.users);

// ✅ Raw SQL
const result = await pool.query(
  'SELECT id, name, email FROM users WHERE role = $1',
  ['ADMIN']
);
```

**Why:** Selecting `*` transfers unnecessary data (especially large text/blob columns),
wastes memory, and can accidentally expose sensitive fields. Explicit column selection
also makes your code self-documenting — you can see exactly what data each query needs.

### Pagination — Cursor-Based

```typescript
// ✅ Cursor-based (efficient, stable)
async function getPosts(cursor?: string, limit = 20) {
  const posts = await prisma.post.findMany({
    take: limit + 1, // fetch one extra to detect "has more"
    ...(cursor && {
      cursor: { id: cursor },
      skip: 1, // skip the cursor item itself
    }),
    orderBy: { createdAt: 'desc' },
    select: { id: true, title: true, createdAt: true },
  });

  const hasMore = posts.length > limit;
  const items = hasMore ? posts.slice(0, limit) : posts;

  return {
    items,
    nextCursor: hasMore ? items[items.length - 1].id : null,
  };
}

// Raw SQL cursor pagination
async function getPostsRaw(cursor?: string, limit = 20) {
  const query = cursor
    ? 'SELECT * FROM posts WHERE created_at < (SELECT created_at FROM posts WHERE id = $1) ORDER BY created_at DESC LIMIT $2'
    : 'SELECT * FROM posts ORDER BY created_at DESC LIMIT $1';

  const params = cursor ? [cursor, limit + 1] : [limit + 1];
  const result = await pool.query(query, params);

  const hasMore = result.rows.length > limit;
  const items = hasMore ? result.rows.slice(0, limit) : result.rows;

  return {
    items,
    nextCursor: hasMore ? items[items.length - 1].id : null,
  };
}
```

### Bulk Operations

```typescript
// ✅ Prisma — bulk create
await prisma.user.createMany({
  data: users, // array of user objects
  skipDuplicates: true,
});

// ✅ Prisma — bulk update with transaction
await prisma.$transaction(
  userIds.map((id) =>
    prisma.user.update({
      where: { id },
      data: { role: 'ADMIN' },
    })
  )
);

// ✅ Raw SQL — bulk insert (much faster for large datasets)
const values = users.map((u, i) =>
  `($${i * 3 + 1}, $${i * 3 + 2}, $${i * 3 + 3})`
).join(', ');

const params = users.flatMap(u => [u.id, u.name, u.email]);

await pool.query(
  `INSERT INTO users (id, name, email) VALUES ${values}
   ON CONFLICT (email) DO UPDATE SET name = EXCLUDED.name`,
  params
);
```

**Why raw SQL for bulk:** ORMs typically generate individual INSERT statements, even in
"bulk" mode. For thousands of rows, a single multi-row INSERT is orders of magnitude
faster because it's one round trip and one transaction. Use ORM for convenience on small
batches; drop to raw SQL for large data loads.

---

## 2. Indexing Strategies

### What to Index

```sql
-- Always index:
-- 1. Foreign keys (most ORMs DON'T auto-create these)
CREATE INDEX idx_posts_author_id ON posts(author_id);

-- 2. Columns in WHERE clauses used frequently
CREATE INDEX idx_users_email ON users(email);

-- 3. Columns used in ORDER BY with LIMIT
CREATE INDEX idx_posts_created_at ON posts(created_at DESC);

-- 4. Composite indexes for multi-column queries
-- Column order matters! Put equality columns first, range columns last
CREATE INDEX idx_posts_published_created
  ON posts(published, created_at DESC);
-- Supports: WHERE published = true ORDER BY created_at DESC
-- Also supports: WHERE published = true (prefix)
-- Does NOT efficiently support: ORDER BY created_at DESC alone

-- 5. Partial indexes for filtered subsets (PostgreSQL)
CREATE INDEX idx_active_users ON users(email)
  WHERE deleted_at IS NULL;
-- Smaller index, faster queries for the common case
```

### What NOT to Index

- Columns with very low cardinality (boolean with 50/50 split — full scan is faster)
- Tables with fewer than ~1000 rows (full scan is faster than index lookup)
- Columns that are written frequently but read rarely (index maintenance cost)
- Every column "just in case" (each index slows down writes)

### Monitoring Index Usage (PostgreSQL)

```sql
-- Find unused indexes
SELECT schemaname, tablename, indexname, idx_scan
FROM pg_stat_user_indexes
WHERE idx_scan = 0
ORDER BY pg_relation_size(indexrelid) DESC;

-- Find slow queries that might need indexes
SELECT query, calls, mean_exec_time, total_exec_time
FROM pg_stat_statements
ORDER BY mean_exec_time DESC
LIMIT 20;

-- Check if a query uses an index
EXPLAIN ANALYZE SELECT * FROM users WHERE email = 'test@example.com';
```

### Index Types (PostgreSQL)

```sql
-- B-tree (default) — equality, range, sorting
CREATE INDEX idx_users_name ON users(name);

-- Hash — equality only, slightly faster than B-tree for exact matches
CREATE INDEX idx_users_email_hash ON users USING hash(email);

-- GIN — full-text search, JSONB, arrays
CREATE INDEX idx_posts_content_gin ON posts USING gin(to_tsvector('english', content));
CREATE INDEX idx_users_metadata ON users USING gin(metadata); -- JSONB column

-- GiST — geometric, range types, full-text (alternative to GIN)
CREATE INDEX idx_events_time_range ON events USING gist(time_range);
```

---

## 3. Migrations

### Prisma Migrations

```bash
# Create migration from schema changes
npx prisma migrate dev --name add_user_roles

# Apply migrations in production
npx prisma migrate deploy

# Reset database (development only!)
npx prisma migrate reset
```

### Drizzle Migrations

```bash
# Generate migration
npx drizzle-kit generate

# Apply migration
npx drizzle-kit migrate

# Push schema directly (development only)
npx drizzle-kit push
```

### Migration Best Practices

```sql
-- ✅ Always make migrations backward-compatible when possible

-- Adding a column: safe (nullable or with default)
ALTER TABLE users ADD COLUMN bio TEXT;
ALTER TABLE users ADD COLUMN status VARCHAR(20) DEFAULT 'active';

-- Renaming a column: dangerous! Do it in steps:
-- Step 1: Add new column
ALTER TABLE users ADD COLUMN full_name VARCHAR(255);
-- Step 2: Copy data
UPDATE users SET full_name = name;
-- Step 3: Deploy app reading from both columns
-- Step 4: Remove old column (after all app instances updated)
ALTER TABLE users DROP COLUMN name;

-- Adding an index: use CONCURRENTLY (PostgreSQL) to avoid locking
CREATE INDEX CONCURRENTLY idx_users_status ON users(status);

-- Dropping a table: never do it in the same deploy as the code change
-- Step 1: Deploy code that no longer uses the table
-- Step 2: Drop the table in a separate migration
```

**Why staged migrations:** In production, you typically have multiple app instances
running during a deploy (rolling update). If you rename a column and deploy new code
simultaneously, old instances will fail when they try to query the old column name.
Staged migrations ensure every version of the code can work with the current schema.

---

## 4. Error Handling & Retry Logic

### Database-Specific Error Handling

```typescript
import { Prisma } from '@prisma/client';

async function createUser(data: CreateUserInput): Promise<User> {
  try {
    return await prisma.user.create({ data });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      switch (error.code) {
        case 'P2002': // Unique constraint violation
          const field = (error.meta?.target as string[])?.[0];
          throw new ConflictError(`User with this ${field} already exists`);
        case 'P2025': // Record not found
          throw new NotFoundError('User', data.id ?? 'unknown');
        case 'P2003': // Foreign key constraint
          throw new ValidationError('Referenced record does not exist');
        default:
          throw new DatabaseError(`Database error: ${error.code}`, error);
      }
    }
    throw error; // Re-throw unknown errors
  }
}

// pg — error codes
async function createUserRaw(data: CreateUserInput): Promise<User> {
  try {
    const result = await pool.query(/* ... */);
    return result.rows[0];
  } catch (error: unknown) {
    if (error && typeof error === 'object' && 'code' in error) {
      const pgError = error as { code: string; constraint?: string };
      switch (pgError.code) {
        case '23505': // unique_violation
          throw new ConflictError(`Duplicate entry: ${pgError.constraint}`);
        case '23503': // foreign_key_violation
          throw new ValidationError('Referenced record does not exist');
        case '23502': // not_null_violation
          throw new ValidationError('Required field is missing');
        case '57014': // query_canceled (timeout)
          throw new TimeoutError('Query timed out');
      }
    }
    throw error;
  }
}
```

### Retry with Backoff for Transient Failures

```typescript
async function withRetry<T>(
  operation: () => Promise<T>,
  options: {
    maxRetries?: number;
    baseDelayMs?: number;
    retryableCodes?: string[];
  } = {}
): Promise<T> {
  const {
    maxRetries = 3,
    baseDelayMs = 100,
    retryableCodes = [
      '40001', // serialization_failure
      '40P01', // deadlock_detected
      '08006', // connection_failure
      '08001', // unable to connect
      '57P03', // cannot_connect_now
    ],
  } = options;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await operation();
    } catch (error: unknown) {
      const isRetryable = error && typeof error === 'object' && 'code' in error
        && retryableCodes.includes((error as { code: string }).code);

      if (!isRetryable || attempt === maxRetries) throw error;

      const delay = baseDelayMs * 2 ** attempt * (0.5 + Math.random() * 0.5);
      await new Promise(resolve => setTimeout(resolve, delay));
    }
  }

  throw new Error('Unreachable');
}

// Usage
const user = await withRetry(() =>
  prisma.$transaction(async (tx) => {
    // transaction that might hit serialization failure
  })
);
```

### Connection Error Recovery

```typescript
// pg pool automatically handles connection drops and reconnects.
// But you should monitor for persistent failures:

let consecutiveFailures = 0;
const MAX_CONSECUTIVE_FAILURES = 5;

pool.on('error', (err) => {
  consecutiveFailures++;
  logger.error('Pool connection error', {
    error: err,
    consecutiveFailures,
  });

  if (consecutiveFailures >= MAX_CONSECUTIVE_FAILURES) {
    logger.fatal('Too many consecutive database failures, shutting down');
    process.exit(1);
  }
});

// Reset counter on successful query
const originalQuery = pool.query.bind(pool);
pool.query = async (...args: Parameters<typeof pool.query>) => {
  const result = await originalQuery(...args);
  consecutiveFailures = 0;
  return result;
};
```
