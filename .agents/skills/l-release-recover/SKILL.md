---
name: l-release-recover
description: Resume missing authorized release steps from a PR, run or version.
disable-model-invocation: true
---
Only on explicit invocation. Read the sibling l-release procedure and its
round record. Resolve the supplied PR/run/version via GitHub to repository,
destination, frozen pair, reviewed head, accepted commit, version, permissions
and confirmation mode. Reconstruct each stage from checks, merge, tag, draft
target, downloaded bytes, release.yml and real site upload logs plus smoke.
Stop on missing access, conflicts or mismatched provenance. Never infer consent.
Re-query unknown delivery or registry status once, then park if still unknown.

Reacquire the same destination claim. Resume only incomplete steps in order.
For a matching partial draft verify existing files against the exact local build
and upload only missing files without clobber. If already public, verify only.
Never move tags, republish or replace delivered assets. Retry a transient failed
check once at unchanged SHA after inspecting logs. For source problems require
fresh tests and reviewed PR (corrective PR after merge, new authorized version
for a published defect). If only back-sync failed retry just that PR. Record
each result and remaining holds separately. Preserve --confirm and cancel.
