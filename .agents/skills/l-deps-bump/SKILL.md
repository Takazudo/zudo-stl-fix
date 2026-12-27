---
name: l-deps-bump
description: Combine native advisories, first-party and compatible dependency updates in one review.
disable-model-invocation: true
---
Run `node scripts/agent-workflows/dependencies.mjs --dry-run` once from root.
Use packageManager-aware shims for the two pnpm versions. This inventories once,
runs npm audit --json or pnpm audit --json per native root and embeds one
l-zudo-bump plan. For other managers use their supported equivalent. An
unavailable report (including network/auth failure) blocks apply, never clear.
Follow sibling l-zudo-bump impact and peer review with that plan, do not rerun it.
Compare installed and allowed versions against registry metadata and published
remediations. Combine compatible third-party patch/minor updates, first-party
edits and advisory fixes into one reviewed plan per lock. Escalate breaking
fixes separately. Preserve scoped policy. No forced fixes, blanket overrides,
relaxed settings, suppressed advisories or npm installs in pnpm workspaces.

Plan by default. On --dry-run stop before edits, installs, copies or commits.
Only with explicit approval apply the agreed edits together once per affected
root. Update locks using the pinned manager, reinstall frozen, test per AGENTS.md,
then rerun only the same native audits. Compare before/after IDs, paths, severity
and fixed versions. Record tests, residual advisories, failures and owners. No release.
