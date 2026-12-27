## Review Mode
- [ ] **Ship** (Trivial / low-risk; merge once CI passes)
- [x] **Show** (Self-verified + subagent-reviewed; ready for quick inspection)
- [ ] **Ask** (Needs design alignment before merge)

## Summary
<!-- 1–3 sentences describing the single cohesive problem this Atomic PR solves. -->

## Context Map

| File | Purpose |
| --- | --- |
| `path/to/file.ts` | What changed and why |

### Intentionally Untouched
- Build artifacts (`dist/`, `pages-dist/`) skipped.
- `package.json` `"version"` untouched (version bumps belong to dedicated Release PRs).
- Pre-existing unstaged local files (e.g., root `AGENTS.md`) excluded.

### Review Focus
- <!-- Top 1–2 risk areas or invariants for reviewers to inspect closely. -->

## Docs-Sync Definition of Done (`docs/DOCS_STANDARD.md`)
- [ ] Updated `HANDOFF_DEV.md` routing table / `ARCHITECTURE.md` codemap if modules or boundaries changed (or N/A — no structural change).
- [ ] Updated `src/<domain>/AGENTS.md` or `docs/adr/` if a domain invariant changed (or N/A).
- [ ] `README.md` / `HANDOFF_DEV.md` obey line budgets and zero dead paths (`node --test tests/docs-hygiene.test.mjs`).

## Verification
- [ ] `npm run check:arch`
- [ ] `npm run typecheck`
- [ ] `node --test tests/*.test.mjs`
- [ ] `npm run build` (temporary `dist/` cleaned)
