# Development instructions

Project: **zudo-stl-fix**. Intended repository: **takazudo/zudo-stl-fix**.

## Product and implementation

Build the real, small macOS drag-and-drop app specified in `docs/PRODUCT.md`. Use a native SwiftUI UI with AppKit where needed and the existing Python geometry engine in a separate bundled helper process. Keep the CLI usable. Do not introduce Electron, a web server, cloud processing, accounts, analytics, a 3D editor, or a new geometry kernel for the MVP.

Inspect existing repository files and instructions before editing. This handoff is not permission to overwrite unrelated work, force-push, change repository visibility, alter branch protections, create a remote repository, or release publicly. The owner creates the repository.

## Invariants

- Original STLs and golden fixtures are immutable inputs. Never replace them.
- Repair scope is conservative. Unsupported is an expected outcome, not a reason to guess a solid.
- A validated mesh is not proof of printability, fit, wall thickness, strength, or design intent.
- Do not silently scale, rotate, translate, smooth, voxelize, fill arbitrary holes, or weld nearby walls.
- Default weld tolerance is zero. Any optional existing-edge collapse must be explicit and reported.
- Revalidate serialized STL coordinates before presenting a repair as ready. Verify stored bytes match those validated.
- Timeout, cancellation, process failure, resource limit, truncated protocol, or uncompleted scan must never become success.
- Healthy inputs create no unnecessary `-fixed` copies. Warnings are visible and distinct from failures.
- Keep exact predicates and existing safety checks unless a tested change justifies a replacement.

## Implementation discipline

The current `engine/stl_doctor.py` and `engine/test_stl_doctor.py` are the baseline, not a finished GUI backend. Add a tested structured worker adapter; do not scrape CLI text. Do not call the CLI's nontransactional output helper as the production save implementation. Prefer small adapters to an early rewrite.

Run `make test-engine` and `make verify-fixtures` before and after engine changes. Add tests for the actual app behavior you implement. Preserve the original fixture hashes and record dependency versions. Never substitute hard-coded file names, face indices, pre-repaired fixtures, or a topology-only test for real repair and intersection validation.

On non-macOS hosts, implement and test everything available: engine adapter, protocol, cancellation controller design, native source, build automation, and non-UI tests. Record macOS compilation/runtime/package tests as pending when they were not run. Do not abandon all work because Xcode or signing credentials are unavailable; do not fabricate screenshots, builds, or test results.

## Development flow

Keep changes reviewable and CI inexpensive. After coordinator cutover, branch from develop for routine work and sync main back by PR to develop. Only reviewed frozen release rounds target main (this migration targets main before develop exists). Do not weaken existing required checks.

Run Linux validation on every PR and pushes to main/develop. Keep production docs deployment on main only. macOS app builds, bundled-helper smoke tests and release binaries run on a local Apple silicon Mac only (owner decision 2026-11-08: no macOS GitHub Actions runners, for cost), and a Linux release workflow only verifies the uploaded release assets. Avoid duplicate push/PR builds and repeated heavyweight builds per commit. A failed check is still actionable; "low CI" does not mean reporting known failures as green.

Implement through the requested milestone, test it, commit it, and open a PR when repository access allows. Do not auto-merge or publish releases unless separately authorized. Report exactly what works, what was tested, the build commands, and the concrete remaining macOS-only checks.

## Local workflows

Use Node 24 for repository checks and tools/deploy. Run `node scripts/agent-workflows/check.mjs` (regenerate adapters with
`--write`) and `node --test scripts/agent-workflows/contract.test.mjs`, then
`make verify PYTHON=python3.12`. See docs/BUILDING.md for native and managed gates.
Use Node 26.15.0 or later inside doc only.
For docs use the packageManager in each independent root (doc and tools/deploy),
frozen installs, doc check/build/check:html/check:links and the Docs workflow's
credential-free asset parity commands. Keep the 24-hour floor except @takazudo/*
and preserve doc/.npmrc's separate undici-types trust exception.

Read this shared file once per scope. Codex and Grok Build Agents Window or clients
without discovery read `.agents/skills/<name>/SKILL.md` directly. Invoke explicitly.
- l-release handles reviewed main rounds and local arm64 draft delivery. The owner's
  explicit ship invocation authorizes merge and publication within its stated scope.
  Respect narrower permissions, --confirm and cancel. Claude l-make-release is an alias.
- l-release-audit is read-only. l-release-recover resumes only authorized missing steps.
- l-zudo-bump plans first-party updates. l-deps-bump includes that plan once alongside
  native advisories and compatible updates. Review before applying. Neither ships.
