# SQL Databases — PostgreSQL & MySQL (Index)

> **When to load:** implementation / code-review agent, if the project uses PostgreSQL, MySQL, or SQLite. This file is an index — the content is split into two focused modules; load the one that matches your task instead of this file.

Best practices for working with relational databases in Node.js/TypeScript.
Covers both ORM (Prisma, Drizzle) and raw driver (pg, mysql2) patterns.

## Modules

### [databases-sql-core.md](databases-sql-core.md)

Everyday relational-database usage: connection management and pooling (pg, mysql2, Prisma,
Drizzle), schema design and data modeling (IDs, soft deletes), transactions and isolation
levels, security (parameterized queries, RLS, encryption), and testing (factories,
repository tests, mocking).

**Load when:** implementing or reviewing schema design, queries via ORMs/query builders,
connection pooling, transactions, or DB test setup — the default module for most SQL tasks.

### [databases-sql-performance.md](databases-sql-performance.md)

Performance and scaling: query optimization (N+1, column selection, cursor pagination,
bulk operations), indexing strategies and index types, safe staged migrations, and error
handling with retry/backoff for transient failures.

**Load when:** implementing or reviewing query optimizations, indexes, migrations, or
retry logic for deadlocks/serialization failures and connection errors.
