---
name: l-release-audit
description: Compare a proposed release with verified deliveries and report documentation gaps without writes.
---
Read-only, including when invoked independently. Accept base, head and intended
targets. Inspect remote refs and delivery records without changing the checkout.
For each target find the last verified delivery (published tag peeled to commit,
download checksum and BUILD-INFO, or Docs deployment version and corresponding
successful non-skipped upload SHA). Unknown evidence blocks a delivery decision.
Use the whole tree for first delivery. Compare actual trees with
`git diff --name-status <delivered> <head>` and inspect patches and intervening PRs.

Return a table with target, changed behavior, affected users, path/line or URL,
gap, reason, suggested correction and ship/skip decision. Map public CLI, worker
protocol, defaults, migrations, app and OS requirements to README, English and
Japanese install, development and usage pages, examples, templates, skills,
notes and each applicable package changelog. Mark irrelevant surfaces N/A with
reason. Check links and generated assets. Distinguish site-only changes from
app changes and private tooling. Compare against the requested scope including
unexpected commits. Repeat against the final tree and report remaining blockers.
