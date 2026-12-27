# Documentation & Handoff Standard (`docs/DOCS_STANDARD.md`)

> **Binding contract for all human and AI contributors.** Whenever you create or update `README.md`, `HANDOFF_DEV.md`, `ARCHITECTURE.md`, nested `AGENTS.md`, or ADRs, follow these rules verbatim. Automated enforcement lives in `tests/docs-hygiene.test.mjs`.

## 1. Diátaxis Ownership Matrix (Single Source of Truth)

Never copy-paste the same directory tree, command list, or invariant explanation across multiple files. Each document owns exactly one role and links to the others:

| Document | Diátaxis Role | Primary Audience | Line Budget | Owns |
| --- | --- | --- | --- | --- |
| `README.md` | Showcase + Quickstart | External devs, players, first-touch agents | `<= 160` lines | Value prop, live demo, technical highlights, quickstart, controls, `llms.txt` index |
| `HANDOFF_DEV.md` | How-to / Shift Handoff | Incoming AI agents & maintainers | `<= 130` lines | Current state snapshot, `Intent -> Files -> Guard Test` routing table, release gotchas |
| `ARCHITECTURE.md` | System Reference (Codemap) | Architects & cross-domain agents | `<= 130` lines | Layer DAG diagram, domain codemap table, global invariants, ADR index |
| `src/<domain>/AGENTS.md` | Local Domain Reference | Agents editing that directory | `<= 45` lines | Allowed deps, domain responsibilities, local hard invariants, domain test command |
| `docs/adr/NNNN-*.md` | Explanation (Why) | Anyone questioning a design trade-off | `<= 40` lines | Context, decision, and consequences for non-obvious invariants |

## 2. Anti-Rot & Context-Efficiency Rules

1. **Zero Line Numbers:** Never cite mutable code line numbers (e.g., `life.ts:518`) in persistent docs—reference symbol names and file paths instead.
2. **Zero Dead Paths:** Every backtick or markdown path to `src/`, `docs/`, `scripts/`, `tests/`, or `.github/` must exist on disk (enforced by `tests/docs-hygiene.test.mjs`).
3. **Zero Historical Changelogs in Root Docs:** Do not append phase logs, commit hashes, or "next-phase wishlists" to `README.md` or `HANDOFF_DEV.md`. Git history and GitHub Issues own history and backlog.
4. **Progressive Disclosure First:** Keep root docs scannable with tables and links. Push deep implementation rules into `src/<domain>/AGENTS.md` or `docs/adr/`.
5. **No Local Machine Paths:** Never hardcode personal disk paths (such as home directories or old local desktop folder names) in tracked docs.

## 3. Definition of Done (Docs-Sync Gate)

Before opening or merging any PR, check `.github/pull_request_template.md` and update the single owning doc if your PR:
- Adds, renames, or splits a module or directory → update `HANDOFF_DEV.md` routing table and `ARCHITECTURE.md` codemap (plus `src/<domain>/AGENTS.md` if local).
- Introduces or changes a rendering, geometry, save, or architecture invariant → add/update an ADR in `docs/adr/` and the owning `AGENTS.md`.
- Changes CLI scripts, URL flags, or release steps → update `README.md` or `HANDOFF_DEV.md` (whichever owns it).
- Tightens `scripts/check-arch.mjs` ratchets → sync the headline metrics in `ARCHITECTURE.md`.
