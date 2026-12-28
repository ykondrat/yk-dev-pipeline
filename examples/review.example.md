# Code Review — URL Shortener API

## Summary

- **Verdict**: ⚠️ Request Changes — one major finding: a slow database can hang redirects
- **Findings**: 🔴 0 | 🟡 1 | 🔵 2
- **Scope**: 18 files (+940 -35), base `a7981ec`, uncommitted work included
- **Risk tier**: high (touches sensitive paths: src/api/middleware/rate-limiter.ts)
- **Areas**: all 18 | **Against**: spec.md, plan.md
- **Checks**: types ✓ | build ✓ | lint ✓ | tests ✓ (18/18) | audit ⊘ (no dependency change)

## Findings

Fix them in this order. One fix at a time: change, verify, then the next one.

### [CR-001] 🟡 Major — Redirect hangs when the database is slow
- **File**: `src/domain/url/url.service.ts:47`
- **Area**: 3 Performance | **Confidence**: 95
- **Problem**: On a cache miss `resolve()` waits for the Prisma query with no timeout. Under
  database load every redirect hangs and uses up the connection pool.
- **Fix**: Wrap the query in a 3-second timeout and return 504 when it expires.
  ```typescript
  const url = await withTimeout(this.repo.findByShortCode(code), DB_TIMEOUT_MS);
  ```
- **Verify**: A test with a repository that never resolves gets 504 within 3 seconds. The
  cache-hit tests still pass.

### [CR-002] 🔵 Minor — Rate limiter keeps expired entries
- **File**: `src/api/middleware/rate-limiter.ts:32`
- **Area**: 3 Performance | **Confidence**: 90
- **Problem**: Entries outside the time window are never removed, so the sorted set grows
  for as long as a client keeps sending requests.
- **Fix**: Call `ZREMRANGEBYSCORE` before counting.
- **Verify**: After the window passes, `ZCARD` returns only the new entries.

### [CR-003] 🔵 Minor — Failed click recording is silent [DEBATABLE]
- **File**: `src/domain/analytics/analytics.service.ts:18`
- **Area**: 5 Error handling | **Confidence**: 85
- **Problem**: `Promise.allSettled` hides rejected writes, so lost analytics leave no trace.
- **Fix**: Log each rejected result with `warn` and the URL id.
- **Verify**: A repository that rejects produces one `warn` line.

## Spec and Plan

| Item | Status | Notes |
|------|--------|-------|
| Create, resolve and delete a URL | ✓ | |
| Click analytics | ✓ | See CR-003 |
| Plan: node-redis | Deviation, justified | ioredis has better types; recorded in the state |

## Impacts

- **Docs**: new endpoint `POST /api/urls`; new environment variable `REDIS_URL`
- **Other phases**: testing needs a timeout case for `resolve()`

## Notes

- **Done well**: cache failures degrade to the database instead of failing the request
  (`cache.ts:22-40`)
- **Open question**: should `expiresAt` accept past dates? The spec doesn't say.
- **Existed before**: none

## Previous Findings

Re-review only; leave this section out of a first review.

| Finding | Outcome | Reviewer verdict |
|---------|---------|------------------|
| CR-004 | Fixed | Confirmed: the health check reports Redis |
| CR-005 | Dismissed: handled in startup | Accepted: `server.ts:31` checks it |

Acceptance rate: 1 of 2 fixed (50%).
