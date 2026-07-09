# TypeScript Patterns

> **When to load:** Load in the implementation or code-review agent whenever the task touches TypeScript code — type design, tsconfig, narrowing, generics, or utility types.
> **See also:** [js-language-and-performance.md](js-language-and-performance.md) — modern JS language features, performance, and algorithms. [nodejs-patterns.md](nodejs-patterns.md) — Node.js runtime, project structure, and server-side patterns.

## Table of Contents
- [Strict Mode — Always](#strict-mode--always)
- [Avoid `any` — Use `unknown` Instead](#avoid-any--use-unknown-instead)
- [Discriminated Unions for State Modeling](#discriminated-unions-for-state-modeling)
- [Type Guards for Safe Narrowing](#type-guards-for-safe-narrowing)
- [Generics — Use Meaningfully, Not Everywhere](#generics--use-meaningfully-not-everywhere)
- [Utility Types — Know the Built-ins](#utility-types--know-the-built-ins)
- [`as const` and Template Literal Types](#as-const-and-template-literal-types)

## Strict Mode — Always

```json
// tsconfig.json
{
  "compilerOptions": {
    "strict": true,
    "noUncheckedIndexedAccess": true,
    "exactOptionalPropertyTypes": true
  }
}
```

**Why:** `strict: true` enables a family of checks (`strictNullChecks`, `strictFunctionTypes`,
`strictBindCallApply`, `noImplicitAny`, `noImplicitThis`, `alwaysStrict`) that catch real bugs
at compile time. `noUncheckedIndexedAccess` is especially valuable — it makes array/object
index access return `T | undefined` instead of `T`, forcing you to handle the case where the
key doesn't exist. This alone prevents a class of runtime errors.

## Avoid `any` — Use `unknown` Instead

```typescript
// ❌ Bad — any disables all type checking downstream
function parseInput(data: any) {
  return data.name.toUpperCase(); // No error, but will crash if data has no name
}

// ✅ Good — unknown forces you to validate before using
function parseInput(data: unknown): string {
  if (typeof data === 'object' && data !== null && 'name' in data) {
    const { name } = data as { name: unknown };
    if (typeof name === 'string') {
      return name.toUpperCase();
    }
  }
  throw new InvalidInputError('Expected object with string "name" property');
}
```

**Why:** `any` is a trapdoor — it silently disables type checking for everything it touches,
and the unsafety propagates through every function that uses the value. `unknown` is the
type-safe counterpart: it accepts any value but forces you to narrow it before using it.
The only legitimate uses of `any` are in type assertions for library interop where the
types are genuinely wrong, and they should always have a comment explaining why.

## Discriminated Unions for State Modeling

```typescript
// ❌ Bad — impossible states are representable
interface ApiResponse {
  loading: boolean;
  error: Error | null;
  data: User[] | null;
}
// loading: false, error: Error, data: User[] — what does this mean?

// ✅ Good — each state is explicit and exhaustive
type ApiResponse =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'error'; error: Error }
  | { status: 'success'; data: User[] };

function handleResponse(response: ApiResponse) {
  switch (response.status) {
    case 'idle':
      return null;
    case 'loading':
      return <Spinner />;
    case 'error':
      return <ErrorMessage error={response.error} />;
    case 'success':
      return <UserList users={response.data} />;
    // TypeScript errors if you miss a case (with noImplicitReturns)
  }
}
```

**Why:** Discriminated unions make impossible states unrepresentable. Instead of having to
reason about which combinations of booleans and nulls are valid, each state is a single
object with exactly the fields that make sense for that state. TypeScript's narrowing
ensures you can only access `error` in the error state and `data` in the success state.
This eliminates an entire class of bugs where code accesses data that doesn't exist in
the current state.

## Type Guards for Safe Narrowing

```typescript
// Custom type guard — use when you need to narrow in reusable ways
function isNonNullable<T>(value: T): value is NonNullable<T> {
  return value !== null && value !== undefined;
}

// Assertion function — use when failure should throw
function assertDefined<T>(
  value: T,
  message: string
): asserts value is NonNullable<T> {
  if (value === null || value === undefined) {
    throw new Error(message);
  }
}

// Usage
const users = [getUser(1), getUser(2), getUser(3)];
const validUsers = users.filter(isNonNullable); // Type: User[]

const config = loadConfig();
assertDefined(config, 'Config file not found'); // narrows to NonNullable<Config>
```

**Why:** Type guards let you create reusable narrowing logic that TypeScript understands.
Without them, you end up with repeated `if (x !== null)` checks or unsafe type assertions.
Assertion functions (`asserts`) are particularly useful at function boundaries — they narrow
the type AND throw if the assertion fails, combining validation and type narrowing in one step.

## Generics — Use Meaningfully, Not Everywhere

```typescript
// ❌ Bad — generic adds no value, just complexity
function getLength<T extends { length: number }>(arr: T): number {
  return arr.length;
}

// ✅ Good — generic preserves the specific type through transformation
function first<T>(arr: readonly T[]): T | undefined {
  return arr[0];
}

// ✅ Good — generic creates a relationship between parameters and return type
function groupBy<T, K extends string | number>(
  items: readonly T[],
  keyFn: (item: T) => K
): Record<K, T[]> {
  return items.reduce((acc, item) => {
    const key = keyFn(item);
    (acc[key] ??= []).push(item);
    return acc;
  }, {} as Record<K, T[]>);
}

// ✅ Good — generic constrains related parameters
function merge<T extends object>(target: T, source: Partial<T>): T {
  return { ...target, ...source };
}
```

**Why:** Generics are valuable when they create a relationship — between input and output,
between multiple parameters, or between a function and its caller. If a generic parameter
is only used once, or if replacing it with a concrete type loses nothing, it's adding
complexity without value. The test: "Does this generic help TypeScript infer something
useful for the caller?" If not, remove it.

## Utility Types — Know the Built-ins

```typescript
// Partial<T> — all properties optional (good for update payloads)
type UserUpdate = Partial<User>;

// Required<T> — all properties required
type CompleteConfig = Required<Config>;

// Pick<T, K> / Omit<T, K> — select or exclude properties
type PublicUser = Omit<User, 'password' | 'email'>;
type Credentials = Pick<User, 'email' | 'password'>;

// Record<K, V> — typed key-value maps
type FeatureFlags = Record<string, boolean>;

// ReturnType<T> / Parameters<T> — extract from function signatures
type QueryResult = ReturnType<typeof executeQuery>;

// Extract<T, U> / Exclude<T, U> — filter union types
type NumericEvent = Extract<Event, { value: number }>;

// Readonly<T> — immutable version
type FrozenConfig = Readonly<Config>;

// Awaited<T> — unwrap Promise types
type ResolvedData = Awaited<ReturnType<typeof fetchData>>;
```

**Why:** Built-in utility types eliminate entire categories of manual type definitions.
They're also more maintainable — `Omit<User, 'password'>` automatically updates when
`User` changes, while a manually defined `PublicUser` would need manual updating.
Know these cold; they're the vocabulary of TypeScript type manipulation.

## `as const` and Template Literal Types

```typescript
// as const — create narrow literal types from values
const ROUTES = {
  home: '/',
  users: '/users',
  user: '/users/:id',
} as const;

type Route = typeof ROUTES[keyof typeof ROUTES]; // '/' | '/users' | '/users/:id'

// Template literal types — type-safe string patterns
type EventName = `on${Capitalize<'click' | 'hover' | 'focus'>}`;
// 'onClick' | 'onHover' | 'onFocus'

// Combine with generics for powerful patterns
type Getter<T extends string> = `get${Capitalize<T>}`;
type Setter<T extends string> = `set${Capitalize<T>}`;
```

**Why:** `as const` bridges the gap between runtime values and compile-time types,
letting you define constants once and derive types from them. This is the "single source
of truth" principle applied to types — no chance of the type and the value getting out
of sync. Template literal types extend this to string patterns, enabling type-safe event
names, route patterns, and similar conventions.