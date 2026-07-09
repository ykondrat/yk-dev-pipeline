# Node.js & Server-Side Patterns

> **When to load:** Load in the implementation or code-review agent for Node.js/server-side tasks — async flows, error handling, process lifecycle, streams, project layout, service design patterns, or server-side security hardening.
> **See also:** [typescript-patterns.md](typescript-patterns.md) — type-level patterns used throughout these examples. [js-language-and-performance.md](js-language-and-performance.md) — language features, event-loop performance, and algorithms. [security-patterns.md](security-patterns.md) — the full security reference (validation, secrets, supply chain, logging).

## Table of Contents
- [Node.js Patterns](#nodejs-patterns)
- [Project Structure](#project-structure)
- [Design Patterns](#design-patterns)
- [Security (Server-Side Essentials)](#security-server-side-essentials)

## Node.js Patterns

### Async/Await — Always, Correctly

```typescript
// ❌ Bad — unhandled promise rejection (crashes Node 15+)
async function processFile(path: string) {
  const data = fs.promises.readFile(path, 'utf-8'); // missing await!
  return JSON.parse(data); // data is a Promise, not a string
}

// ❌ Bad — catching too broadly, losing context
async function fetchUser(id: string) {
  try {
    const response = await fetch(`/api/users/${id}`);
    const data = await response.json();
    return processUserData(data);
  } catch (error) {
    console.log('Something went wrong'); // which step failed? what error?
    return null; // caller has no idea what happened
  }
}

// ✅ Good — specific error handling, proper propagation
async function fetchUser(id: string): Promise<User> {
  const response = await fetch(`/api/users/${id}`);

  if (!response.ok) {
    throw new HttpError(response.status, `Failed to fetch user ${id}`);
  }

  const data: unknown = await response.json();
  return parseUser(data); // throws ValidationError if invalid
}
```

**Why:** Async/await is syntactic sugar over Promises, but it changes error handling
semantics significantly. Missing `await` silently creates a detached promise whose
rejection crashes the process. Catching too broadly hides the actual failure. The
principle: handle errors at the level where you can do something meaningful about them,
and let everything else propagate with full context.

### Error Handling — Typed, Structured, Intentional

```typescript
// Define an error hierarchy for your domain
class AppError extends Error {
  constructor(
    message: string,
    public readonly code: string,
    public readonly statusCode: number = 500,
    public readonly cause?: Error
  ) {
    super(message);
    this.name = this.constructor.name;
  }
}

class NotFoundError extends AppError {
  constructor(resource: string, id: string) {
    super(`${resource} not found: ${id}`, 'NOT_FOUND', 404);
  }
}

class ValidationError extends AppError {
  constructor(
    message: string,
    public readonly field: string,
    public readonly value: unknown
  ) {
    super(message, 'VALIDATION_ERROR', 400);
  }
}

class ExternalServiceError extends AppError {
  constructor(service: string, cause: Error) {
    super(`${service} request failed: ${cause.message}`, 'EXTERNAL_ERROR', 502, cause);
  }
}

// Use at boundaries
async function getUserHandler(req: Request): Promise<Response> {
  try {
    const user = await userService.getById(req.params.id);
    return Response.json(user);
  } catch (error) {
    if (error instanceof AppError) {
      return Response.json(
        { error: error.code, message: error.message },
        { status: error.statusCode }
      );
    }
    // Unknown errors — log full detail, return generic message
    logger.error('Unhandled error in getUserHandler', { error });
    return Response.json(
      { error: 'INTERNAL_ERROR', message: 'An unexpected error occurred' },
      { status: 500 }
    );
  }
}
```

**Why:** Unstructured error handling (bare `throw new Error('something went wrong')`)
makes debugging hard and error responses inconsistent. A typed error hierarchy lets you:
(1) distinguish between expected errors (not found, validation) and unexpected ones (bugs),
(2) map errors to HTTP status codes at the boundary, (3) include machine-readable error
codes for API consumers, (4) chain causes for debugging without exposing internals to users.
The `cause` property (ES2022) preserves the original error while wrapping it in domain context.

### Process Signal Handling

```typescript
// Graceful shutdown — critical for production services
function setupGracefulShutdown(
  server: http.Server,
  cleanup: () => Promise<void>
) {
  let isShuttingDown = false;

  const shutdown = async (signal: string) => {
    if (isShuttingDown) return;
    isShuttingDown = true;

    logger.info(`Received ${signal}, starting graceful shutdown...`);

    // Stop accepting new connections
    server.close();

    // Set a hard deadline
    const forceTimeout = setTimeout(() => {
      logger.error('Graceful shutdown timed out, forcing exit');
      process.exit(1);
    }, 30_000);

    try {
      // Run cleanup (close DB connections, flush logs, etc.)
      await cleanup();
      clearTimeout(forceTimeout);
      logger.info('Graceful shutdown complete');
      process.exit(0);
    } catch (error) {
      logger.error('Error during shutdown cleanup', { error });
      process.exit(1);
    }
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));

  // Catch unhandled errors — log and exit (don't try to recover)
  process.on('unhandledRejection', (reason) => {
    logger.fatal('Unhandled promise rejection', { reason });
    process.exit(1);
  });

  process.on('uncaughtException', (error) => {
    logger.fatal('Uncaught exception', { error });
    process.exit(1);
  });
}
```

**Why:** In production, processes receive SIGTERM (from orchestrators like Kubernetes or
Docker) and SIGINT (from Ctrl+C). Without handling these, the process dies immediately,
potentially leaving database connections open, in-flight requests dropped, and data
inconsistent. Graceful shutdown stops accepting new work, finishes in-flight work, cleans
up resources, then exits. The hard timeout prevents hanging forever if cleanup gets stuck.
Unhandled rejections and uncaught exceptions should always crash the process — a process
in an unknown state is more dangerous than a restarted process.

### Streams — Use for Large Data

```typescript
import { createReadStream, createWriteStream } from 'node:fs';
import { pipeline } from 'node:stream/promises';
import { Transform } from 'node:stream';

// ❌ Bad — loads entire file into memory
async function processLargeFile(path: string) {
  const content = await fs.promises.readFile(path, 'utf-8');
  const lines = content.split('\n'); // entire file in memory
  return lines.filter(line => line.includes('ERROR'));
}

// ✅ Good — processes line by line, constant memory
async function processLargeFile(inputPath: string, outputPath: string) {
  const filterErrors = new Transform({
    transform(chunk, encoding, callback) {
      const lines = chunk.toString().split('\n');
      const errors = lines.filter((line: string) => line.includes('ERROR'));
      if (errors.length > 0) {
        callback(null, errors.join('\n') + '\n');
      } else {
        callback();
      }
    },
  });

  await pipeline(
    createReadStream(inputPath, { encoding: 'utf-8' }),
    filterErrors,
    createWriteStream(outputPath)
  );
}
```

**Why:** Node.js streams process data in chunks, keeping memory usage constant regardless
of input size. `readFile` loads the entire file into a single Buffer — fine for config
files, catastrophic for log files or data dumps. `pipeline` (from `node:stream/promises`)
handles backpressure automatically and cleans up resources if any stream errors. Rule of
thumb: if the data could be larger than ~50MB, use streams.

### Worker Threads — CPU-Intensive Work

```typescript
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';

// Heavy computation blocks the event loop — move it to a worker
if (isMainThread) {
  async function hashPasswords(passwords: string[]): Promise<string[]> {
    return new Promise((resolve, reject) => {
      const worker = new Worker(new URL(import.meta.url), {
        workerData: { passwords },
      });
      worker.on('message', resolve);
      worker.on('error', reject);
    });
  }
} else {
  // Worker thread
  const { passwords } = workerData as { passwords: string[] };
  const hashed = passwords.map(pw => bcrypt.hashSync(pw, 12));
  parentPort?.postMessage(hashed);
}
```

**Why:** Node.js is single-threaded for JavaScript execution. CPU-heavy work (hashing,
image processing, complex calculations) blocks the event loop, making the entire process
unresponsive to I/O. Worker threads run JavaScript in parallel OS threads, keeping the
main thread free for I/O. Use them for any computation that takes >100ms. For simpler
cases, consider `node:child_process` with `fork()`.

---

## Project Structure

### Layered Architecture

```
src/
├── index.ts              # Entry point — bootstraps the app
├── config/               # Environment, constants, feature flags
│   ├── index.ts
│   └── env.ts
├── types/                # Shared type definitions
│   ├── index.ts          # Re-exports
│   ├── user.ts
│   └── api.ts
├── domain/               # Business logic — no framework dependencies
│   ├── user/
│   │   ├── user.service.ts
│   │   ├── user.repository.ts  # Interface
│   │   └── user.errors.ts
│   └── order/
│       └── ...
├── infrastructure/       # External concerns — DB, APIs, file system
│   ├── database/
│   │   ├── client.ts
│   │   └── user.repository.impl.ts  # Implements domain interface
│   └── external-api/
│       └── payment.client.ts
├── api/                  # HTTP layer — routes, middleware, serialization
│   ├── routes/
│   │   ├── user.routes.ts
│   │   └── order.routes.ts
│   ├── middleware/
│   │   ├── auth.ts
│   │   ├── error-handler.ts
│   │   └── validate.ts
│   └── server.ts
└── utils/                # Pure utility functions
    ├── date.ts
    └── string.ts
```

**Why:** Layered architecture creates a dependency direction: API → Domain → Infrastructure.
The domain layer contains business logic with no framework dependencies — it could work
with Express, Fastify, or a CLI. The infrastructure layer implements interfaces defined by
the domain. This makes the core logic testable without mocking HTTP servers or databases,
and makes it possible to swap infrastructure (e.g., PostgreSQL to MongoDB) without changing
business logic. The key rule: dependencies point inward, never outward.

### Barrel Exports

```typescript
// types/index.ts — re-exports from a directory
export type { User, UserRole } from './user.js';
export type { ApiResponse, PaginatedResponse } from './api.js';
export { UserStatus } from './user.js'; // enums are values, not just types

// Usage — clean imports from outside the directory
import type { User, ApiResponse } from './types/index.js';
```

**Why:** Barrel exports (index.ts re-export files) create a clean public API for each
directory. External code imports from the barrel, not from individual files. This means
you can reorganize files within the directory without breaking imports elsewhere. It also
makes it explicit which exports are "public" — anything not re-exported from the barrel
is an implementation detail.

**Caution:** Don't use barrels in leaf directories with only 1-2 files — it adds indirection
without benefit. Don't create circular barrel dependencies (A's barrel imports from B's
barrel which imports from A's barrel).

### Module Boundaries

```typescript
// ❌ Bad — reaching into another module's internals
import { hashPassword } from '../auth/utils/crypto.js';

// ✅ Good — import from the module's public API
import { hashPassword } from '../auth/index.js';

// Each module defines what it exposes
// auth/index.ts
export { authenticate, hashPassword } from './auth.service.js';
export type { AuthToken, AuthConfig } from './auth.types.js';
// Internal details like ./utils/crypto.js are not exported
```

**Why:** Module boundaries prevent spaghetti dependencies. If module A reaches into module
B's internal files, any refactoring of B's internals breaks A. By only importing from
the barrel, B can freely reorganize internally. This is the "information hiding" principle
applied to project structure. In larger projects, consider enforcing this with ESLint rules
(e.g., `eslint-plugin-import` boundaries).

### Configuration Pattern

```typescript
// config/env.ts — validated, typed configuration
import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().default(3000),
  DATABASE_URL: z.string().url(),
  LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
  CORS_ORIGIN: z.string().default('*'),
});

export type Env = z.infer<typeof envSchema>;

let _config: Env | null = null;

export function getConfig(): Env {
  if (!_config) {
    const result = envSchema.safeParse(process.env);
    if (!result.success) {
      console.error('❌ Invalid environment variables:');
      console.error(JSON.stringify(result.error.format(), null, 2));
      process.exit(1);
    }
    _config = result.data;
  }
  return _config;
}
```

**Why:** Configuration is a cross-cutting concern that every part of the application needs.
Validating it once at startup (fail fast) with a typed schema means: (1) missing or invalid
config crashes immediately with a clear error, not halfway through a request, (2) every
consumer gets typed access without parsing strings, (3) defaults are explicit and
centralized. The lazy singleton pattern ensures validation happens exactly once.

---

## Design Patterns

### Repository Pattern — Abstract Data Access

```typescript
// Define the interface in the domain layer
interface UserRepository {
  findById(id: string): Promise<User | null>;
  findByEmail(email: string): Promise<User | null>;
  create(data: CreateUserInput): Promise<User>;
  update(id: string, data: Partial<User>): Promise<User>;
  delete(id: string): Promise<void>;
}

// Implement in the infrastructure layer
class PrismaUserRepository implements UserRepository {
  constructor(private prisma: PrismaClient) {}

  async findById(id: string): Promise<User | null> {
    return this.prisma.user.findUnique({ where: { id } });
  }

  async create(data: CreateUserInput): Promise<User> {
    return this.prisma.user.create({ data });
  }
  // ...
}

// The domain layer depends on the interface, not the implementation
class UserService {
  constructor(private userRepo: UserRepository) {} // interface, not Prisma

  async getUser(id: string): Promise<User> {
    const user = await this.userRepo.findById(id);
    if (!user) throw new NotFoundError('User', id);
    return user;
  }
}
```

**Why:** The repository pattern decouples business logic from data access implementation.
`UserService` doesn't know or care whether data comes from PostgreSQL, MongoDB, or a
JSON file — it only knows the `UserRepository` interface. This makes business logic
testable (inject a mock repository), swappable (change databases without changing logic),
and readable (business methods express intent, not SQL).

### Factory Pattern — Complex Object Creation

```typescript
// When object creation involves logic, validation, or defaults
class NotificationFactory {
  static createEmail(to: string, subject: string, body: string): EmailNotification {
    return {
      type: 'email',
      to: to.toLowerCase().trim(),
      subject,
      body,
      createdAt: new Date(),
      retryCount: 0,
      priority: subject.includes('URGENT') ? 'high' : 'normal',
    };
  }

  static createSMS(phone: string, message: string): SMSNotification {
    if (message.length > 160) {
      throw new ValidationError('SMS message must be 160 characters or less');
    }
    return {
      type: 'sms',
      phone: phone.replace(/\D/g, ''),
      message,
      createdAt: new Date(),
      retryCount: 0,
    };
  }
}
```

**Why:** Factories centralize creation logic that would otherwise be duplicated everywhere
objects are created. They enforce invariants (SMS length), apply defaults (timestamps,
retry counts), and normalize input (lowercase email, strip phone formatting). When creation
logic changes, you update one place instead of every `new Notification(...)` call.

### Strategy Pattern — Swappable Algorithms

```typescript
// Define strategy interface
interface PricingStrategy {
  calculate(basePrice: number, quantity: number): number;
}

// Concrete strategies
const standardPricing: PricingStrategy = {
  calculate: (base, qty) => base * qty,
};

const bulkPricing: PricingStrategy = {
  calculate: (base, qty) => {
    const discount = qty >= 100 ? 0.2 : qty >= 50 ? 0.1 : 0;
    return base * qty * (1 - discount);
  },
};

const subscriptionPricing: PricingStrategy = {
  calculate: (base, qty) => base * qty * 0.8, // 20% subscriber discount
};

// Context uses strategy
class OrderService {
  constructor(private pricing: PricingStrategy) {}

  calculateTotal(items: OrderItem[]): number {
    return items.reduce(
      (total, item) => total + this.pricing.calculate(item.price, item.quantity),
      0
    );
  }
}

// Swap strategy at runtime
const pricing = user.isSubscriber ? subscriptionPricing : standardPricing;
const orderService = new OrderService(pricing);
```

**Why:** The strategy pattern replaces conditional logic (`if subscriber... else if bulk...`)
with composable objects. Each strategy is independently testable, new strategies can be
added without modifying existing code (open/closed principle), and the selection logic is
separated from the algorithm logic. In TypeScript, strategies can be simple objects with
methods — no need for class hierarchies.

### Builder Pattern — Complex Configuration

```typescript
class QueryBuilder<T> {
  private conditions: string[] = [];
  private params: unknown[] = [];
  private sortField?: string;
  private sortDir: 'ASC' | 'DESC' = 'ASC';
  private limitVal?: number;
  private offsetVal?: number;

  where(field: keyof T & string, op: '=' | '>' | '<' | 'LIKE', value: unknown): this {
    this.conditions.push(`${field} ${op} $${this.params.length + 1}`);
    this.params.push(value);
    return this;
  }

  orderBy(field: keyof T & string, direction: 'ASC' | 'DESC' = 'ASC'): this {
    this.sortField = field;
    this.sortDir = direction;
    return this;
  }

  limit(n: number): this {
    this.limitVal = n;
    return this;
  }

  offset(n: number): this {
    this.offsetVal = n;
    return this;
  }

  build(): { query: string; params: unknown[] } {
    let query = `SELECT * FROM ${this.table}`;
    if (this.conditions.length) query += ` WHERE ${this.conditions.join(' AND ')}`;
    if (this.sortField) query += ` ORDER BY ${this.sortField} ${this.sortDir}`;
    if (this.limitVal) query += ` LIMIT ${this.limitVal}`;
    if (this.offsetVal) query += ` OFFSET ${this.offsetVal}`;
    return { query, params: this.params };
  }
}

// Usage — readable, chainable, safe
const { query, params } = new QueryBuilder<User>('users')
  .where('age', '>', 18)
  .where('status', '=', 'active')
  .orderBy('name')
  .limit(10)
  .build();
```

**Why:** The builder pattern shines when constructing complex objects with many optional
parameters. Without it, you'd either have a constructor with 10 parameters (confusing)
or a config object with 10 optional fields (no guidance on valid combinations). The
fluent interface (method chaining) makes construction readable and discoverable. Builders
also enforce construction order and can validate the final configuration in `build()`.

---

## Security (Server-Side Essentials)

> **Note:** The general security topics formerly covered here — input validation at the
> boundary (Zod schemas), secrets management and log redaction, dependency auditing,
> lockfiles, and version pinning — are covered in depth in
> [security-patterns.md](security-patterns.md) (Input Validation & Output Encoding,
> Supply Chain Security, Cryptography & Secrets, Logging & Error Disclosure).
> This section keeps only the server-side essentials not covered there.

### SQL/NoSQL Injection Prevention

```typescript
// ❌ NEVER interpolate user input into queries
const user = await db.query(`SELECT * FROM users WHERE id = '${userId}'`);

// ✅ Use parameterized queries
const user = await db.query('SELECT * FROM users WHERE id = $1', [userId]);

// ✅ Use an ORM/query builder — they parameterize automatically
const user = await prisma.user.findUnique({ where: { id: userId } });

// ✅ For dynamic queries, use allowlists
const ALLOWED_SORT_FIELDS = ['name', 'created_at', 'email'] as const;
type SortField = typeof ALLOWED_SORT_FIELDS[number];

function buildQuery(sortBy: string): string {
  if (!ALLOWED_SORT_FIELDS.includes(sortBy as SortField)) {
    throw new ValidationError(`Invalid sort field: ${sortBy}`);
  }
  return `SELECT * FROM users ORDER BY ${sortBy}`;
}
```

**Why:** Injection attacks remain the most common web vulnerability. Any place where user
input is concatenated into a query string (SQL, NoSQL, LDAP, OS commands) is a potential
injection point. Parameterized queries separate data from code, making injection impossible.
ORMs handle this automatically but can be bypassed with raw query methods — be extra
careful with those.

### Path Traversal Prevention

```typescript
import { resolve, join, relative } from 'node:path';

// ❌ Dangerous — user can escape the directory
function readUserFile(filename: string) {
  return fs.readFile(`./uploads/${filename}`);
  // filename = "../../etc/passwd" → reads /etc/passwd
}

// ✅ Safe — resolve and verify the path stays in bounds
function readUserFile(filename: string): Promise<Buffer> {
  const baseDir = resolve('./uploads');
  const filePath = resolve(baseDir, filename);

  // Verify the resolved path is still within the base directory
  const relativePath = relative(baseDir, filePath);
  if (relativePath.startsWith('..') || resolve(filePath) !== filePath) {
    throw new ValidationError(`Invalid file path: ${filename}`);
  }

  return fs.promises.readFile(filePath);
}
```

**Why:** Path traversal (directory traversal) lets attackers read or write files outside
the intended directory by using `../` sequences or absolute paths. Always resolve the
final path and verify it's still within the expected directory. This applies to any
operation that takes a user-supplied filename or path: file reads, writes, deletions,
directory listings, and ZIP extraction.

### Dependency Security

For dependency auditing (`npm audit`), lockfiles, and exact-version pinning, see
[security-patterns.md](security-patterns.md) (Supply Chain Security).

```typescript
// Be cautious with dynamic imports of user-specified modules
// ❌ Never do this
const mod = await import(userInput);

// ✅ Allowlist specific modules
const ALLOWED_PLUGINS = new Map([
  ['markdown', () => import('./plugins/markdown.js')],
  ['csv', () => import('./plugins/csv.js')],
]);

function loadPlugin(name: string) {
  const loader = ALLOWED_PLUGINS.get(name);
  if (!loader) throw new Error(`Unknown plugin: ${name}`);
  return loader();
}
```

**Why:** Your dependencies are part of your attack surface. A compromised or malicious
dependency executes with your application's full permissions. Never dynamically import
user-specified module names — this is equivalent to arbitrary code execution.