---
name: l-zudo-bump
description: Plan or explicitly apply reviewed Takazudo dependency updates.
disable-model-invocation: true
---
From root run `node scripts/agent-workflows/resolve-bumps.mjs [all | @takazudo/name ...] [--json] [--dry-run]`.
Default is plan only. In composite mode consume the supplied plan without another
lookup. Read each manifest, independent lock, workspace catalog and override,
including nested docs. Report generated/vendor resources, templates, peer ranges
and ZUDO_DEPS_PINS.md separately even when there are no changes. Never mutate
fixtures, examples, symlinks or nested checkouts. Check published notes and
package diffs for every candidate, user impact, peer compatibility and linked
pins (including zfb runtime and wasm). Resolve stale tags and ask before
graduating a prerelease. Preserve aliases, floating and local specs.

Review the exact --json output. Only after explicit approval pass that unchanged
JSON on stdin with the same filters, for example
`node scripts/agent-workflows/resolve-bumps.mjs all --apply < "$REVIEWED_PLAN"`.
Never pipe a fresh lookup directly to apply. Changes to candidates or input
fingerprints require another review. Inspect the resulting diff before install.
Adapt consumers, approved co-version pins and generated resources as needed.
Dry-run wins over every write including install, copy, pins, locks and commit.
Use the owning pinned manager per affected root to refresh locks, frozen install
and run AGENTS.md gates. Record old/new, reasons, evidence and unresolved items.
No release.
