# ADR-11: Zod schemas are the single source of contract types

- **Status:** Accepted
- **Date:** 2026-11-24
- **Owner:** W0

## Context

Build plan section 3 gives the contracts as TypeScript interfaces and says W0 finalises them with
zod schemas (principle: "Validation: zod ... runtime validation matches shared types"). Keeping an
interface and a schema in parallel invites drift.

## Options considered

1. Hand-written interfaces plus separate zod schemas, kept in sync by review.
2. Zod schemas only; types come from `z.infer`.
3. Zod schemas only, plus the plan's interfaces kept as a compile-time check.

## Decision

Option 3. Types are `z.infer` of the schemas. `packages/shared/src/contract-types.test.ts` holds a
copy of each plan interface and asserts that it and the inferred type are mutually assignable, so a
schema change that breaks the plan's contract fails `pnpm typecheck`. This was checked by
deliberately breaking one interface and confirming the typecheck failed.

## Consequences

- One place to change a contract; runtime validation and static types cannot disagree.
- Intended contract changes need two edits: the schema, and the plan copy in the test (which is the
  point: it forces a conscious `docs/contract-changes.md` entry).
- `z.partialRecord` is used for `Partial<Record<GasKey, ...>>`; a plain `z.record` with enum keys
  would make every key required in zod 4.

## Tags

No numbers involved. The one assumption made here is the 0 to 100 range for health scores, tagged
`ours` in `docs/contract-changes.md` (CC-001).
