# ADR-6: Config with sources and "unavailable" handling

- **Status:** Accepted (W1 part; W2 extends it to the gas tables)
- **Date:** 2026-11-25
- **Owner:** W1, W2

## Context

Build plan principle 5 says no invented numbers, and section 6 says a blank spec cell is
"unavailable", never guessed. The spec has real blanks: `k21` for every cooling mode except ONAF,
and many gas-table cells.

## Decision

- Every parameter is a `ConfigParam`: `{ value, unit?, source, tag }`. `tag` is `verified` (a source
  was opened; the spec's check marks) or `ours` (an assumption of this project; the spec's diamond).
  `source` names the spec section and source id.
- A blank is `value: null`. The schema needs a tag, so blanks carry `ours`; there is no value to
  attribute and `isUnavailable` is what code checks.
- Readers never return a default for a blank. `resolveNumbers` returns
  `{ ok: false, missing, flags }`, where each flag is `<param key>.unavailable`
  (for example `thermal.k21.unavailable`), so the twin can pass it to `TwinOutput.flags`.
- A value that is present but wrong (not a number, out of range, or the 273/383 pair out of step)
  is a configuration error and throws `ValidationError`. It is not a blank.
- `requireResolved` turns a blank into `UnavailableParameterError` for code that cannot continue
  without it.
- Parameter tables from the spec are kept as data with their blanks (`thermal-table.ts`), not
  restated in logic.

## Consequences

- The default asset (TUP, ONAF, outdoor) has no blanks, so the first release runs end to end.
- Choosing another cooling mode makes `thermal.k21` unavailable. See the open question in
  `docs/contract-changes.md` (CC-002): `TwinOutput.thermal` and `.aging` cannot be null, so a blank
  thermal parameter cannot be shown as a null output under the frozen contract.
- `aging.lNormalH` for NORMAL paper is `ours` and raises the flag
  `aging.lNormal.assumedForNormalPaper`, because the spec gives 180,000 h only at the 110 °C
  reference.
- Alternative considered and rejected: defaulting blanks to a "typical" value. That is exactly what
  the plan forbids.

## Tags

No model numbers decided here.
