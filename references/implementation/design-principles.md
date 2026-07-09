# Design Principles — DRY, KISS, SOLID & Beyond

> **When to load:** mandatory for every implementation run and every code-review run —
> these principles govern every structural decision (new modules, services, abstractions,
> refactors) and are the yardstick for design-quality findings.
> **See also:** [clean-code-principles.md](clean-code-principles.md) — function/naming-level
> craft; [gof-patterns.md](gof-patterns.md) — concrete patterns that implement these
> principles; [implementation-standards.md](implementation-standards.md) — the condensed
> self-review checklist.

Principles are **heuristics, not laws**. Each one earns its keep only when it reduces the
cost of change. When principles conflict, resolve in this order: **working code → KISS →
YAGNI → everything else**. A simple duplicate that ships beats an elegant abstraction
that doesn't.

## Table of Contents

- [How to Apply These Principles](#how-to-apply-these-principles)
- [DRY — Don't Repeat Yourself](#dry--dont-repeat-yourself)
- [KISS — Keep It Simple](#kiss--keep-it-simple)
- [YAGNI — You Aren't Gonna Need It](#yagni--you-arent-gonna-need-it)
- [SOLID](#solid)
- [Composition Over Inheritance](#composition-over-inheritance)
- [Law of Demeter](#law-of-demeter)
- [Principle of Least Astonishment](#principle-of-least-astonishment)
- [Separation of Concerns](#separation-of-concerns)
- [Cohesion & Coupling](#cohesion--coupling)
- [Quick Reference Card](#quick-reference-card)
- [Sources](#sources)

## How to Apply These Principles

| Tension | Resolution |
|---|---|
| DRY says extract; AHA says wait | Wait. Extract on the ~3rd occurrence, when the shape of the abstraction is proven ([rule of three](#the-rule-of-three)) |
| SOLID says abstract; KISS says direct | Abstract only at **volatility points** — places you have *evidence* will change (multiple implementations exist or are scheduled) |
| YAGNI says skip it; ops says you'll regret it | YAGNI applies to *features and abstractions*, never to error handling, input validation, logging, or security |
| OCP says extend, don't modify | In application code (not library code), modifying a 20-line function you own is usually simpler than an extension seam |

**TypeScript-specific calibration:** TS is structurally typed — you do NOT need an
`interface` + `Impl` pair for every class. Introduce an interface when there are (or will
verifiably be) **two or more implementations**, or you need to invert a dependency for
testing. A single-implementation interface is ceremony, not design.

## DRY — Don't Repeat Yourself

> "Every piece of **knowledge** must have a single, unambiguous, authoritative
> representation within a system." — Hunt & Thomas, *The Pragmatic Programmer*

DRY is about **knowledge**, not text. Two code blocks that *look* identical but encode
*different business rules* are NOT duplication — merging them couples things that must be
free to change independently.

```typescript
// NOT duplication — coincidental similarity, different knowledge:
const isValidUsername = (s: string) => s.length >= 3 && s.length <= 20;
const isValidTeamName = (s: string) => s.length >= 3 && s.length <= 20;
// Usernames and team names have separate rules that happen to match today.
// Merging them means a future team-name change silently rewrites username policy.

// REAL duplication — one piece of knowledge, two representations:
// tax rate 0.21 hardcoded in checkout.ts AND in invoice.ts → extract ONE constant/fn.
```

**What DRY actually covers** (beyond copy-pasted functions):

- Constants and config values repeated across files
- Business rules re-implemented in the DB schema, the API layer, and the UI
- Type shapes re-declared instead of derived (`Pick<>`, `Omit<>`, `z.infer<>`)
- Documentation that restates what code already expresses

### The wrong abstraction

> "Duplication is far cheaper than the wrong abstraction." — Sandi Metz

The failure mode: an abstraction is extracted, requirements diverge, and each caller adds
a parameter/flag/conditional rather than "break DRY". The shared function accumulates every
caller's special case until it's harder to understand than the duplication it replaced.

```typescript
// The wrong abstraction, mid-decay — flags multiplying with each new caller:
function renderList(items: Item[], opts: {
  sortable?: boolean; groupBy?: string; forEmail?: boolean;
  skipHeader?: boolean; adminView?: boolean; legacyMode?: boolean;
}) { /* a conditional per flag — no one can predict its output anymore */ }
```

**Recovery:** inline the abstraction back into its callers, delete the parameters each
caller doesn't use, and let the remaining true duplication (if any) suggest a better
seam. Deleting a bad abstraction is progress, not regression.

### The rule of three

AHA — *Avoid Hasty Abstractions* (Kent C. Dodds): **prefer duplication until the
abstraction becomes obvious.**

1. First occurrence — write it.
2. Second — copy it, and *notice*.
3. Third — now you have three real call sites proving which parts vary and which are
   fixed. Extract exactly that.

## KISS — Keep It Simple

The simplest design that meets the requirement wins. Complexity must be *paid for* by a
requirement that exists today.

**Over-engineering signals — stop and simplify when you see yourself:**

- Adding a layer (factory, wrapper, mapper, "manager") with exactly one caller and one
  implementation
- Writing a generic solution for a single concrete case ("while I'm here, I'll make it
  handle any format…")
- Introducing a new library/pattern the codebase doesn't already use, for a problem a
  built-in solves
- Config options nobody asked for
- An inheritance tree deeper than ~2 levels

**Simplicity is measured at the reader, not the writer:** code is simple when the next
developer can predict its behavior from its name and one read of its body. Clever
one-liners, implicit control flow, and magic conventions are complexity in disguise.

```typescript
// Over-engineered for one use:
class DiscountStrategyFactory {
  static create(type: string): IDiscountStrategy { /* registry, DI, reflection… */ }
}

// KISS — the requirement is "10% off orders over 100":
const discount = (total: number) => (total > 100 ? total * 0.1 : 0);
// Upgrade to a strategy map WHEN a second discount rule actually arrives.
```

## YAGNI — You Aren't Gonna Need It

> "Always implement things when you actually need them, never when you just foresee that
> you need them." — Extreme Programming

Speculative features cost four times: build cost, carry cost (every reader must understand
them), repair cost (they're usually wrong when the real requirement lands), and the
opportunity cost of what you didn't build instead.

**YAGNI applies to:** extra endpoints "for later", unused generality (generics with one
instantiation, plugin systems with one plugin), premature optimization, speculative
configuration, "future-proof" columns and fields.

**YAGNI does NOT apply to** (cheap now, expensive to retrofit):

- Error handling and input validation at boundaries
- Structured logging and observability hooks
- Security controls (authn/z, parameterized queries, secret handling)
- Tests
- Choosing accurate names and types — precision today is not speculation

**The test:** can you point to a task in `plan.md` or a requirement in `spec.md` that
needs this? If not, don't build it. Note the idea in a comment or the plan instead.

## SOLID

Five principles for change-friendly object/module design (Robert C. Martin). In TS they
apply to modules and functions as much as classes.

### S — Single Responsibility Principle

A module should have **one reason to change** — one stakeholder/concern driving its edits.
Not "does one thing", but "answers to one master".

```typescript
// Violation: three reasons to change (pricing rules, DB schema, email templates)
class OrderService {
  calculateTotal(order: Order) { /* pricing */ }
  saveOrder(order: Order) { /* persistence */ }
  emailReceipt(order: Order) { /* notification */ }
}

// Split by concern — each unit owned by one kind of change:
const calculateTotal = (order: Order): Money => { /* pricing only */ };
class OrderRepository { save(order: Order) { /* persistence only */ } }
class ReceiptMailer { send(order: Order) { /* notification only */ } }
```

Heuristic: describe the module in one sentence without "and". If you can't, split it.

### O — Open/Closed Principle

Open for extension, closed for modification: new behavior should be *addable* without
editing tested code — **at points where variation is proven**.

```typescript
// Each new payment method previously meant editing (and re-risking) this switch:
type PaymentHandler = (amount: Money) => Promise<Receipt>;
const handlers: Record<PaymentMethod, PaymentHandler> = {
  card: payByCard,
  paypal: payByPaypal,
  // adding "crypto" = add a line here + a new function; existing code untouched
};
```

Caveat: don't pre-build extension seams for variation that doesn't exist — that's a YAGNI
violation wearing an OCP badge. One `switch` with two cases is fine.

### L — Liskov Substitution Principle

Any subtype must be usable wherever its base type is expected **without the caller
knowing the difference**: same accepted inputs (or wider), same guaranteed outputs (or
narrower), no new exception types, no surprise side effects.

```typescript
// Violation — ReadOnlyFile narrows the contract by throwing:
interface FileHandle { read(): Buffer; write(data: Buffer): void; }
class ReadOnlyFile implements FileHandle {
  read() { /* ok */ }
  write() { throw new Error('read-only'); }  // callers of FileHandle now blow up
}

// Fix: model the capability in the type system instead of violating it at runtime:
interface Readable { read(): Buffer; }
interface Writable { write(data: Buffer): void; }
// Functions require exactly the capability they use: (f: Readable & Writable) => …
```

Smell: `instanceof` / type-tag checks on a subtype in caller code — the hierarchy is
lying about substitutability.

### I — Interface Segregation Principle

Many small, client-shaped interfaces beat one fat one. No consumer should be forced to
depend on methods it doesn't use.

```typescript
// Fat interface: the report generator is forced to "implement" sending & retries
interface MessageChannel { send(m: Msg): void; retry(id: string): void; render(m: Msg): string; }

// Segregated — each consumer names only what it needs:
interface MessageRenderer { render(m: Msg): string; }
interface MessageSender { send(m: Msg): void; }
```

In TS, prefer declaring narrow parameter types at the *consumer* (`fn(logger:
Pick<Logger, 'warn'>)`) — structural typing makes segregation nearly free.

### D — Dependency Inversion Principle

High-level policy must not depend on low-level detail; both depend on an abstraction
**owned by the policy side**. In practice: domain code declares the interface it needs;
infrastructure implements it; wiring happens at the entry point (composition root).

```typescript
// Domain declares what it needs (it owns this type):
interface OrderStore { save(order: Order): Promise<void>; }
const placeOrder = (store: OrderStore) => async (order: Order) => {
  /* business rules */ await store.save(order);
};

// Infrastructure implements it: class PgOrderStore implements OrderStore { … }
// Entry point wires them: const handler = placeOrder(new PgOrderStore(pool));
```

Benefits show up immediately in tests: the domain runs against an in-memory `OrderStore`
with no DB. Caveat: invert dependencies at architectural boundaries (I/O, third-party
services), not between every pair of internal functions.

## Composition Over Inheritance

Model **has-a / uses-a** with composition; reserve inheritance for a true, stable
**is-a** with LSP-clean substitution. Inheritance is the strongest coupling a language
offers — a base-class change ripples into every descendant.

```typescript
// Inheritance trap: "a ReportEmailer is-a Emailer is-a Logger…" fragile tower.
// Composition — capabilities as parts:
class ReportService {
  constructor(
    private readonly renderer: MessageRenderer,
    private readonly sender: MessageSender,
  ) {}
  publish(report: Report) { this.sender.send({ body: this.renderer.render(report) }); }
}
```

In modern TS, plain functions + closed-over dependencies often replace both: composition
is the default, classes are an implementation detail.

## Law of Demeter

Talk only to your **direct** collaborators — don't reach through an object to its
neighbors' neighbors. Every extra link in `a.b().c().d()` couples you to two more shapes
that can change.

```typescript
// Violation — knows Order → Customer → Wallet → balance:
if (order.getCustomer().getWallet().getBalance() >= total) { … }

// Tell, don't ask — the owner of the data does the work:
if (order.customerCanPay(total)) { … }
```

Scope notes: fluent builders and pipelines (`arr.filter().map().slice()`) return *the
same kind of thing* by design — those chains are fine. The law targets chains that
traverse **object structure**. For plain data (DTOs, config), `config.server.port` is
data access, not a Demeter violation.

## Principle of Least Astonishment

Code should do what its name, signature, and context promise — nothing else. Surprise is
where bugs breed, because readers act on what they *expect*, not what the code does.

- A function named `getUser` must not create users, mutate caches, or send events
- No hidden side effects: a `calculate*` / `is*` / `format*` function is pure — always
- Match the codebase's existing conventions (error style, naming, folder layout) even if
  you privately prefer another — local consistency beats global preference
- Keep argument order conventional (`(needle, haystack)` vs whatever the rest of the
  codebase does — copy it)
- If behavior *must* be surprising, make the name carry the surprise
  (`deleteUserAndAuditLog`, `getUserOrCreate`)

## Separation of Concerns

Different kinds of change live in different places. The classic cut: **transport / HTTP**
(parse, validate, respond) → **domain** (business rules, pure where possible) →
**infrastructure** (DB, queues, third-party APIs). A pricing-rule change should never
touch a controller; an ORM swap should never touch pricing.

```typescript
// One Express handler doing all three concerns = untestable knot.
// Separated:
app.post('/orders', async (req, res) => {          // transport
  const cmd = parseOrderCommand(req.body);          // boundary validation
  const result = await placeOrder(orderStore)(cmd); // domain (pure-ish, injectable)
  res.status(201).json(toOrderResponse(result));    // transport
});
```

This is SRP applied at the architecture scale, and it's what makes DIP worth wiring.

## Cohesion & Coupling

The two forces every principle above serves: **maximize cohesion** (things that change
together live together) and **minimize coupling** (things that change separately can be
changed separately).

- Organize by **feature/domain**, not by kind (`orders/` with its routes+service+store
  beats `controllers/` + `services/` + `models/` scattered across the tree)
- A module's public surface (its `export`s) is a promise — keep it minimal; every export
  is a coupling point someone will use
- Smell — *shotgun surgery*: one logical change forces edits in many files → cohesion
  failure. Smell — *ripple effect*: touching one file breaks distant tests → coupling
  failure.

## Quick Reference Card

| Principle | One-liner | Apply when | Watch out |
|---|---|---|---|
| DRY | One authoritative home per piece of *knowledge* | Same rule/constant in 2+ places | Coincidental similarity is not duplication |
| AHA / Rule of 3 | Duplication beats the wrong abstraction | Tempted to extract on 2nd occurrence | Flags/params multiplying in a shared fn |
| KISS | Simplest design that meets today's requirement | Always — the default | "Simple" = simple for the reader |
| YAGNI | Build it when it's needed, not foreseen | Any "for later" feature/seam | Never applies to validation, security, logging, tests |
| SRP | One reason to change per module | Module description needs "and" | Over-splitting into anemic fragments |
| OCP | Add behavior without editing tested code | Proven variation points | Speculative seams are YAGNI violations |
| LSP | Subtypes substitute silently | Any inheritance/interface impl | `instanceof` checks in callers |
| ISP | Client-shaped interfaces | Consumers ignoring most of an interface | TS structural typing makes this cheap — use it |
| DIP | Policy owns the interface; detail implements | Architectural boundaries (I/O, vendors) | Don't invert every internal call |
| Composition > Inheritance | Has-a beats is-a | Sharing behavior | Inheritance only for LSP-clean is-a |
| Law of Demeter | Talk to direct collaborators only | `a.b().c().d()` structure chains | Fluent APIs/pipelines are fine |
| Least Astonishment | Do what the name promises | Naming, side effects, conventions | Surprising behavior needs a surprising name |
| Separation of Concerns | Transport / domain / infrastructure | Every endpoint & feature | Business logic in controllers |
| Cohesion & Coupling | Change together → live together | Folder & module layout | Shotgun surgery, ripple effects |

## Sources

- Hunt & Thomas, *The Pragmatic Programmer* (DRY as knowledge, not text)
- [Sandi Metz — The Wrong Abstraction](https://sandimetz.com/blog/2016/1/20/the-wrong-abstraction)
- [Kent C. Dodds — AHA Programming](https://kentcdodds.com/blog/aha-programming)
- [LogRocket — Applying SOLID principles to TypeScript](https://blog.logrocket.com/applying-solid-principles-typescript/)
- [FullStack Mark — SOLID Design Principles in TypeScript](https://fullstackmark.com/post/27/solid-design-principles-in-typescript)
- [Software Engineering: A Modern Approach — Ch. 5 Design Principles](https://softengbook.org/chapter5)
- [webpro/programming-principles — categorized overview](https://github.com/webpro/programming-principles)
- [Boldare — KISS, YAGNI & DRY](https://www.boldare.com/blog/kiss-yagni-dry-principles/)
