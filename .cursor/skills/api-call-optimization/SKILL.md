---
name: api-call-optimization
description: Reduces redundant, slow, or expensive HTTP and RPC traffic through measurement, batching, caching, concurrency control, and payload discipline. Use when improving API latency, cost, rate limits, N+1 patterns, mobile/offline behavior, or when the user mentions API optimization, fewer requests, deduplication, or backend load.
disable-model-invocation: true
---

# API call optimization

## Principles

1. **Measure first**: identify hot paths (count, latency, bytes, errors, rate-limit headers) before changing behavior.
2. **Correctness before cleverness**: caching, batching, and deduplication must preserve auth, ordering, and invalidation rules the product depends on.
3. **Prefer one well-designed call** over many fragile micro-calls when the server can support it safely.

## Client-side patterns

- **Deduplicate in flight**: collapse identical concurrent GETs (or idempotent reads) into a single network promise; share the result.
- **Debounce / throttle**: user-driven triggers (search, resize, scroll) should not fire a request per keystroke or event without bounds.
- **Batch and coalesce**: where the API allows, combine operations (bulk endpoints, GraphQL one document, JSON:API `include`, field masks) instead of sequential per-id calls.
- **Parallelize safely**: run independent requests concurrently with a concurrency cap; avoid unbounded `Promise.all` storms.
- **Pagination and caps**: request the smallest page size and field set that still meets the UI; use cursors when available.
- **Conditional requests**: use `ETag` / `If-None-Match` or `Last-Modified` when the server supports them to skip body transfer.
- **Compression**: ensure acceptable encodings (`br`, `gzip`) for large JSON; avoid sending huge blobs when a URL or reference suffices.

## Server / BFF patterns

- **Eliminate N+1**: resolve related entities in one query round (joins, `IN` lists, DataLoader-style batching per request) instead of per-row fetches.
- **Stable contracts**: version breaking changes; prefer additive fields over chatty discovery endpoints hit on every page load.
- **Auth and caching**: separate public cacheable responses from personalized ones; set explicit cache headers or disable caching where responses vary by user or session.

## Retries and resilience

- **Idempotency keys** for mutating retries; avoid duplicate side effects.
- **Exponential backoff with jitter**; honor `Retry-After` when present.
- **Circuit breaking** when upstream is failing: fail fast instead of hammering.

## Payload and transport

- Shrink JSON: omit nulls, trim unused fields, prefer compact timestamps or numeric IDs where appropriate.
- Use **HTTP/2 or HTTP/3** where available; reuse connections; align with connection pool limits on the client runtime.

## What to deliver in a review or implementation

When applying this skill to code:

1. State the **measured** bottleneck (too many calls, slow TTFB, large bodies, rate limits, error storms).
2. Propose a **minimal** change set (one layer at a time: client batching vs server join vs cache).
3. Call out **risks**: stale cache, race conditions, auth leakage across users, thundering herd on cold cache.
4. If adding cache or deduplication, specify **TTL or invalidation** and how correctness is preserved.

## Anti-patterns

- Caching personalized responses without scoping the cache key to tenant/user/session.
- Batching without size limits (oversized payloads, timeouts).
- Aggressive retries on non-idempotent endpoints without keys.
- Micro-optimizing serialization while N+1 or chatty orchestration dominates cost.
