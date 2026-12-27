---
name: l-release
description: Explicitly ship a frozen develop round via main and a local arm64 GitHub draft.
disable-model-invocation: true
user-invocable: true
argument-description: "Optional: patch | minor | major | X.Y.Z, plus --confirm (stop at the draft) or cancel"
---

# /l-release

Ship the compiled `zudo-stl-fix.app` as a GitHub Release asset, so users download it instead of building it.

The build pipeline already exists; this skill only orchestrates it. Do not reimplement it:

| Piece | Role |
| --- | --- |
| `packaging/Info.plist` `CFBundleShortVersionString` | **Version source of truth** (no leading `v`). Tag = `v<version>`. |
| `scripts/release-macos-local.sh --upload v<ver>` | Full native build + tests + relocated-helper smoke, writes `zudo-stl-fix-<ver>-macos-arm64.zip` + `.sha256`, creates a **draft** Release targeting HEAD, uploads both. Refuses a dirty tree, an unpushed HEAD, a tag/plist mismatch, or a non-draft release. |
| `scripts/verify_release_asset.py` | Checks the zip (arm64 Mach-O, Info.plist version, `LSMinimumSystemVersion` 27.0, BUILD-INFO commit, checksum). |
| `.github/workflows/release.yml` | On `release: published`, re-downloads and re-verifies the assets on Linux. |

Owner decision 2026-11-08: no macOS GitHub Actions runners. The binary is **always** built on this local Apple silicon Mac.

## Invocation & autonomy

- `/l-release` — judge the level from commits since the last tag (see Step 2), then run end to end: bump PR → merge → build → draft → notes → **publish** → watch `release.yml`. Invoking the skill is the owner's authorization to merge the bump PR and publish the Release (AGENTS.md: "do not publish releases unless separately authorized" — this invocation is that authorization). Do not stop to ask "publish?".
- `/l-release patch|minor|major|X.Y.Z` — force the level or exact version.
- `--confirm` — print the proposal and wait for approval before the first mutation; stop at the unpublished draft and tell the user to publish it (`gh release edit v<ver> --draft=false`).
- `/l-release cancel` — jump to [Cancel](#cancel).
- The only autonomous-mode question: a no-argument run whose commits contain a breaking change (major). Ask before bumping major.

## Boundaries

- Never replace originals or golden fixtures; never edit tests to make the build pass. A failing native gate stops the release.
- Never force-push, never `--amend`, never push a tag by hand (the draft Release creates the tag), never retarget a **published** Release or re-upload its assets — bump the version instead.
- Never replace existing assets, including on drafts. Verify matching SHA-256 before skipping them.
- The archive is **ad hoc signed only — not Developer ID signed, not notarized.** Release notes must say so. Never tell users to strip quarantine wholesale (`xattr -cr`), disable Gatekeeper, or use admin rights; the sanctioned path is **System Settings → Privacy & Security → Open Anyway**.
- Run heavy work in the background with the approved host guard where required
  (docs/BUILDING.md). Never depend on a personal skill installation.

## Round record and ownership

Require explicit owner ship intent. Preserve narrower instructions over defaults.
For cancel go directly to Cancel. Before any writes inspect remote refs, all
release PRs, branches, runs, drafts, tags and prior records. Resume a matching
round with l-release-recover, stop for a competing owner. Capture remote main M
and develop D as exact SHAs and use sibling l-release-audit per destination on
the proposed union (inspect both sides and merge base). Show commits M..D and
all undelivered work, block unauthorized extras or conflicts. Skip unaffected
targets with reasons (site only needs no app bump, native build or draft).
If nothing remains, stop. For site-only work skip Mac checks, version selection and
app notes. Show the scope and honor --confirm before writes, then follow Steps 4
and 8 only. Explain that merging docs can deploy automatically even in draft mode.

After proposal approval where required, serialize by repository and destination.
Use one shared GitHub tracking issue per round with a deterministic title
`Release <repo> main <M> <D>`. Re-list active claims after creation, earliest
open claim for overlapping destinations wins, others link and stop. Keep it open
through verification and sync. Record owner, M, D, prior delivery SHAs, targets,
scope, authorization mode, version, PR/head, accepted SHA, checks, artifact
digests, deployment IDs, smoke and sync separately. Re-read before every write.
Never take over an active writer. Recover incomplete work before starting anew.

## Step 1: Preconditions (read-only)

Abort with a clear message if any fails:

```bash
[[ $(uname -s) == Darwin && $(uname -m) == arm64 ]]               # native arm64 macOS
[[ $(sysctl -n sysctl.proc_translated 2>/dev/null || echo 0) == 0 ]]  # not Rosetta
(( $(sw_vers -productVersion | cut -d. -f1) >= 27 ))
python3.12 -c 'import sys; assert sys.version_info[:3] == (3,12,14)'
xcodebuild -version
gh auth status
git ls-remote origin refs/heads/main refs/heads/develop
[[ -z $(git status --porcelain) ]]
```

Also list leftover drafts — `gh release list --json tagName,isDraft --jq '.[] | select(.isDraft) | .tagName'`. A matching draft goes through recovery; a draft for some other version is an orphan — mention it in the final report, do not delete it unasked.

## Step 2: Determine the version

Read CUR from the proposed union. Compare the develop value below with M and
their merge base. Honor an already accepted main bump and stop for conflicts.

```bash
git show "$D:packaging/Info.plist" | plutil -extract CFBundleShortVersionString raw -
LAST_TAG=$(gh release view --json tagName --jq .tagName)    # may be empty
```

- Verify against remote tags and delivery evidence. Only a successful, complete listing with no prior deliveries and no release tags establishes first release. A lookup error blocks. Reject downgrades and ambiguous versions.

- **No tag yet (first release):** release `CUR` as is unless an argument says otherwise. No version bump.
- **`CUR` is newer than `LAST_TAG`** (already bumped, e.g. a previous run stopped after merge): release `CUR` without bumping again.
- **Otherwise** bump from `CUR`:
  - explicit `X.Y.Z` → that (must be greater than `LAST_TAG`).
  - `major|minor|patch` → that level.
  - no argument → read `git log --oneline <verified-app-SHA>..<proposed-union>`: any `BREAKING`/`!:` → major (ask first); any `feat` or user-visible app/engine behaviour change → minor; otherwise patch. While `0.x`, a breaking change bumps **minor** and needs no question.
- If the audited union has no undelivered work, stop: nothing to release.

`CFBundleVersion` (build number) increments by 1 on every bump.

## Step 3: Draft the release notes (read-only)

Group `git log --no-merges <verified-app-SHA>..<proposed-union>` (whole history for the first release; summarize at feature level, not commit-by-commit) into **Features / Fixes / Other**, user-facing wording. Skip docs-site-only and CI-only noise unless nothing else changed. Keep in memory until approved, then save to a private scratch notes file using this frame:

```markdown
## Download

`zudo-stl-fix-<ver>-macos-arm64.zip` — macOS 27 or later on Apple silicon (arm64) only.

1. Download the zip and unzip it (double-click in Finder).
2. Move `zudo-stl-fix.app` to `/Applications`.
3. First launch: this build is ad hoc signed, **not** Developer ID signed or notarized, so macOS blocks it once. Open it, dismiss the dialog, then go to **System Settings → Privacy & Security** and click **Open Anyway**.

Verify the download (optional): `shasum -a 256 -c zudo-stl-fix-<ver>-macos-arm64.zip.sha256`

A passing check is not proof of printability — see https://zudo-stl-fix.zudolab.dev/docs/concepts/validation-is-not-printability/

## Changes

### Features
- …

### Fixes
- …
```

Print the target version and notes. With `--confirm`, wait for approval here; otherwise continue.

## Step 4: Release PR

Skip only for a previously accepted exact release tree in recovery.
Fetch and verify M is still current. Use a unique temporary branch and merge
only frozen D, leaving later develop work for next time. Stop on conflicts.
Run the plutil lines only for a bump.

```bash
git switch -c release/<round> "$M"
git merge --no-ff "$D"
plutil -replace CFBundleShortVersionString -string <ver> packaging/Info.plist
plutil -replace CFBundleVersion -string <build+1> packaging/Info.plist
```

`plutil -replace` rewrites the file's formatting; if the diff is more than the two values, restore it and edit the two `<string>` values with the Edit tool instead.

**Docs still saying "build it yourself"** — check `grep -rln 'No public release\|公開リリースはまだ\|公開リリースは存在しません' doc/src/content README.md`. If any match (first release only), rewrite in the same PR, keeping EN and JA in sync:

- `doc/src/content/docs{,-ja}/getting-started/install-and-run.mdx`: lead with "Download" → link `https://github.com/Takazudo/zudo-stl-fix/releases/latest`, the unzip / Applications / Open Anyway steps from Step 3, then keep "Build locally" as the secondary path for developers.
- `doc/src/content/docs{,-ja}/develop/release-status.mdx`: releases are published to GitHub Releases via a local Mac build and draft; still ad hoc signed, not notarized; keep the Developer ID section.
- `README.md` status sentence.

Do not edit the docs to link a version number; `releases/latest` stays correct across releases.

Repair all applicable docs and notes here, regenerate derived outputs and repeat
l-release-audit. Run AGENTS.md gates and make verify-hashes. Stage only reviewed
files, commit with attribution, push the unique branch and open a PR to main.
Record the final head and exact base. Require review and successful current
`check` and `build` plus all repository-required checks for that pair. Missing,
skipped, cancelled or failed checks block. No label, marker or bot exception.
On head or base change rebuild the candidate as needed with the same D and
repeat diff, audit, tests and review. With authorization and unchanged pair use
`gh pr merge <PR> --merge --match-head-commit <head>`. Verify returned merge
parents, accepted tree and actual main checks. Stop on drift. Check out the
accepted commit detached and clean for delivery, never a moving branch tip.

## Step 5: Build and upload the draft (heavy, background)

At the merged HEAD (the script requires HEAD to be on the remote and the tree clean):

```bash
PYTHON=python3.12 bash scripts/release-macos-local.sh --upload v<ver>
```

Run with `run_in_background: true` and wait for the completion notification. It runs the engine venv install, PyInstaller helper, `swift test` (with the real worker), release build, codesign verify, relocated-bundle smoke, archive + checksum, `verify_release_asset.py`, creates the draft (`--target HEAD`) if missing, and uploads.

On failure read the log tail, report the failing stage and stop. For a managed guard verdict of ENV_SUSPECT recheck remote state and retry once only if upload never started.

Confirm the upload:

```bash
gh release view v<ver> --json isDraft,targetCommitish,assets \
  --jq '{isDraft, targetCommitish, assets: [.assets[].name]}'
```

Must be a draft targeting the merged HEAD with exactly the `.zip` and `.zip.sha256`.

## Step 6: Notes and publish

Download both draft files to fresh scratch and verify as in Step 7 against the
accepted SHA. Recheck draft identity, exact target, assets and tag absence or
match immediately before edits and again before publication.

```bash
gh release edit v<ver> --title "zudo-stl-fix v<ver>" --notes-file <notes file from Step 3>
```

- `--confirm`: stop here. Report the draft URL and `gh release edit v<ver> --draft=false --latest`.
- Default: `gh release edit v<ver> --draft=false --latest`.

## Step 7: Watch release.yml

```bash
gh run list --workflow release.yml --event release --commit "$ACCEPTED"
gh run view "$MATCHED_RUN"
```

Use only the matching tag and commit. Pending evidence stays pending.
Red: the Release is already public with unverified assets — say so plainly at the top of the report, include the failing log lines (`gh run view "$RUN" --log-failed | tail -40`), and recommend the fix path (bump to the next patch and release again; do not re-upload over the published assets).

Final smoke from the user's side: download the published asset into a fresh scratch dir and verify it.

```bash
D=$(mktemp -d)
gh release download v<ver> --dir "$D"
(cd "$D" && shasum -a 256 -c *.sha256)
python3.12 -I scripts/verify_release_asset.py "$D" --version <ver> --commit "$(git rev-parse v<ver>^{commit})"
```

## Step 8: Report

For site changes check the main Docs run at the accepted SHA, actual non-skipped
upload, version, changed routes in both languages and 404 smoke. No manual deploy.
For app verify peeled tag equals accepted SHA. Report per-target status, PR,
release URL, version, SHA, files, checksums, checks, orphan drafts and holds.
After verifying deliveries, merge accepted main history into current develop via
a normal sync PR with both checks. Preserve later work, verify ancestry and
record completion. Never publish from feature or sync PRs.

## Cancel

Stop all further steps. Require explicit cancellation identifying one owned draft.
Verify exact repository, tag, draft ID, target SHA and unpublished state again
immediately before deletion. On ambiguity stop. Leave branches and tags alone.

For a draft that should not ship:

```bash
gh release list --json tagName,isDraft --jq '.[] | select(.isDraft) | .tagName'
gh api --method DELETE repos/Takazudo/zudo-stl-fix/releases/<verified-draft-id>
```

Never delete a tag, even if one predates the draft.

Never delete a published Release as part of cancel; that needs the owner's explicit request. A merged version bump is not reverted — the next run releases that version (Step 2 "CUR is newer than LAST_TAG").

For failures follow sibling l-release-recover. Never delete a stale draft automatically.

For a read-only decision cross-check run `node scripts/agent-workflows/release-gate.mjs`
with a JSON object on stdin as in contract.test.mjs. Map base/head to the reviewed
pair, includedDevelop to the actual merge parent, accepted to the verified merge
SHA, verified to post-merge evidence, targets to authorized publications and
delivery to missing, verified or unknown per target. Set reviewed and audited separately to `{head, base, result: "success"}` from their own evidence. Re-read cancellation before merge and each delivery. Set cancelled on either record to stop. Use fresh facts before
each step. A model result never grants authority or replaces the gates above.
