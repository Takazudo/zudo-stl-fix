import test from "node:test";
import assert from "node:assert/strict";
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { check, names } from "./check.mjs";
import { inventory, resolveBumps } from "./resolve-bumps.mjs";
import { classify, composite } from "./dependencies.mjs";
import { next, ownsClaim } from "./release-gate.mjs";

const read = (f) => readFileSync(f, "utf8");
function temp(t) {
  const dir = mkdtempSync(join(tmpdir(), "agent-test-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}
function snapshot(dir) {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => {
      const f = join(e.parentPath, e.name);
      return [f, read(f)];
    });
}

test("ordinary files, all adapters, alias, scopes and repeat generation", (t) => {
  check();
  const dir = temp(t);
  for (const file of ["AGENTS.md", "CLAUDE.md", ".agents", ".grok", ".claude"])
    cpSync(file, join(dir, file), { recursive: true });
  const before = snapshot(dir);
  check(dir, true);
  check(dir, true);
  assert.deepEqual(snapshot(dir), before);
  for (const client of [".claude", ".grok"])
    for (const name of names.concat(
      client === ".claude" ? ["l-make-release"] : [],
    )) {
      const entry = join(dir, client, "skills", name);
      const text = read(join(entry, "SKILL.md"));
      const target = join(entry, text.match(/Read (\S+)/)[1]);
      assert.equal(
        target,
        join(
          dir,
          ".agents/skills",
          name === "l-make-release" ? "l-release" : name,
          "SKILL.md",
        ),
      );
      const args = 'patch --confirm "two words" cancel';
      assert(text.replace("$ARGUMENTS", args).includes(args));
    }
  const adapter = join(dir, ".grok/skills/l-release/SKILL.md");
  writeFileSync(adapter, "stale");
  assert.throws(() => check(dir));
  check(dir, true);
  mkdirSync(join(dir, "doc"));
  const a = join(dir, "doc/AGENTS.md"),
    c = join(dir, "doc/CLAUDE.md");
  writeFileSync(a, "local");
  assert.throws(() => check(dir));
  writeFileSync(c, "@AGENTS.md\n");
  check(dir);
  writeFileSync(a, "@CLAUDE.md");
  assert.throws(() => check(dir));
  writeFileSync(a, "local");
  writeFileSync(c, "@AGENTS.md\nlocal");
  assert.throws(() => check(dir));
  writeFileSync(c, "@AGENTS.md\n");
  const duplicate = join(dir, ".codex/skills/l-release");
  mkdirSync(duplicate, { recursive: true });
  cpSync(adapter, join(duplicate, "SKILL.md"));
  assert.throws(() => check(dir));
  rmSync(join(duplicate, "SKILL.md"));
  rmSync(join(dir, ".agents/skills/l-release/SKILL.md"));
  assert.throws(() => check(dir, true));
});

const meta = (latest, others = [], tags = {}) => ({
  "dist-tags": { latest, ...tags },
  versions: Object.fromEntries([latest, ...others].map((v) => [v, {}])),
});
test("nested lock ownership, first party selection, no partial plan writes", async (t) => {
  const dir = temp(t);
  const put = (f, obj) => writeFileSync(join(dir, f), JSON.stringify(obj));
  put("pnpm-lock.yaml", {});
  for (const d of [
    "doc",
    "fixtures",
    "templates",
    "checkout",
    "build",
    "node_modules",
  ]) {
    mkdirSync(join(dir, d));
    put(d + "/package.json", {
      dependencies: { "@takazudo/b": "~2.0.0-next.9" },
    });
  }
  mkdirSync(join(dir, "checkout/.git"));
  symlinkSync(join(dir, "doc"), join(dir, "link"), "dir");
  put("doc/pnpm-lock.yaml", {});
  put("doc/pnpm-workspace.yaml", { catalog: {} });
  const specs = [
    "workspace:*",
    "npm:alias@1",
    "file:x",
    "link:x",
    "git:x",
    "https://x",
    "catalog:",
    "latest",
    "*",
    "1.x",
  ];
  put("package.json", {
    dependencies: {
      "@takazudo/a": "^1.0.0",
      ...Object.fromEntries(specs.map((v, i) => ["@takazudo/x" + i, v])),
    },
    peerDependencies: { "@takazudo/a": "^1.0.0" },
    overrides: { a: "1" },
  });
  const tree = inventory(dir);
  assert.equal(tree.roots.length, 2);
  assert.equal(tree.manifests.length, 2);
  const lookup = (n) =>
    n === "@takazudo/a"
      ? meta("1.2.0")
      : meta("1.9.0", ["2.0.0-next.9", "2.0.0-next.10", "2.1.0-next.11"], {
          next: "2.0.0-next.9",
        });
  const before = snapshot(dir);
  const run = (args, fn = lookup) => resolveBumps(args, tree, fn);
  const plan = await run(["all", "--json", "--apply", "--dry-run"]);
  assert.deepEqual(
    plan.changes.map((c) => c.to),
    ["^1.2.0", "~2.0.0-next.10"],
  );
  assert.equal(plan.changes[1].root, join(dir, "doc"));
  assert(plan.review.some((x) => x.reason?.includes("stale")));
  assert(plan.review.some((x) => x.key?.includes("catalog")));
  assert(plan.review.some((x) => x.field === "peerDependencies"));
  for (const from of specs) assert(plan.review.some((x) => x.from === from));
  assert.equal((await run(["@takazudo/a"])).changes.length, 1);
  assert.equal(
    (await run(["@takazudo/a"], () => meta("0.1.0"))).changes.length,
    0,
  );
  await assert.rejects(
    run(["--apply"], () => meta("2.0.0")),
    /graduation/,
  );
  await assert.rejects(
    run(["--apply"], (n) => {
      if (n.endsWith("/b")) throw Error("offline");
      return lookup(n);
    }),
    /offline/,
  );
  assert.deepEqual(snapshot(dir), before);
  const approved = await run(["@takazudo/a"]);
  await resolveBumps(["@takazudo/a", "--apply"], tree, lookup, approved);
  assert.equal(
    JSON.parse(read(join(dir, "package.json"))).dependencies["@takazudo/a"],
    "^1.2.0",
  );
  put("doc/package.json", { dependencies: { "@takazudo/a": "1.0.0" } });
  const exact = await resolveBumps(["--dry-run"], inventory(dir), lookup);
  assert.equal(exact.changes[0].to, "1.2.0");
  writeFileSync(join(dir, "doc/package.json"), "{");
  assert.throws(() => inventory(dir));
});

test("native reports, one composite resolution and no writes on dry-run or error", async () => {
  const tree = { roots: [{ manager: "pnpm" }] };
  const reports = [1, 0].map((total) =>
    classify({
      status: total,
      stdout: JSON.stringify({ metadata: { vulnerabilities: { total } } }),
    }),
  );
  const unavailable = classify({ status: 1, stdout: '{"error":"network"}' });
  let writes = 0,
    resolutions = 0;
  const options = {
    tree,
    read: () => reports[writes],
    resolve: async (args, t) => {
      assert.equal(t, tree);
      assert(args.includes("--dry-run"));
      resolutions++;
    },
    reviewAndApply: () => writes++,
  };
  await composite(options);
  assert.equal(writes, 0);
  assert.equal(resolutions, 1);
  const failed = await composite({
    ...options,
    dryRun: false,
    read: () => unavailable,
  });
  assert(failed.blocked);
  assert.equal(writes, 0);
  const result = await composite({ ...options, dryRun: false });
  assert.equal(result.before[0].state, "advisories");
  assert.equal(result.after[0].state, "clear");
  assert.equal(writes, 1);
  assert.equal(resolutions, 3);
});

test("effective age policy in both workspace sources", () => {
  for (const dir of ["doc", "tools/deploy"]) {
    const yaml = read(dir + "/pnpm-workspace.yaml");
    assert.deepEqual(yaml.match(/^minimumReleaseAge.*$/gm), [
      "minimumReleaseAge: 1440",
      "minimumReleaseAgeExclude:",
    ]);
    const list = yaml.split("minimumReleaseAgeExclude:\n")[1].trim();
    assert.equal(list, "- '@takazudo/*'");
    const allowed = (pkg, h) =>
      h * 60 >= Number(yaml.match(/minimumReleaseAge: (\d+)/)[1]) ||
      pkg.startsWith(list.slice(3, -2));
    assert(allowed("@takazudo/new", 1));
    assert(!allowed("@other/new", 1));
    assert(!allowed("create-new", 1));
    assert(allowed("normal", 25));
  }
});

test("workflow validation on all PRs, isolated docs deploy, local packaging", () => {
  for (const [file, job] of [
    ["checks", "check"],
    ["docs", "build"],
  ]) {
    const text = read(".github/workflows/" + file + ".yml");
    assert.match(text, /^  pull_request:\n  push:/m);
    assert(text.includes("jobs:\n  " + job + ":\n    runs-on: ubuntu-latest"));
    assert.doesNotMatch(
      text.split("\n  deploy:")[0],
      /labels|skip ci|if:|secrets\./i,
    );
  }
  assert(
    read(".github/workflows/docs.yml").includes(
      "if: (github.event_name == 'push' || github.event_name == 'workflow_dispatch') && github.ref == 'refs/heads/main'",
    ),
  );
  assert.match(
    read(".github/workflows/release.yml"),
    /release:\n    types: \[published\]/,
  );
  assert.doesNotMatch(
    read("doc/zfb.config.ts"),
    /docSources|AGENTS\.md|CLAUDE\.md/,
  );
  assert.doesNotMatch(
    read("scripts/build-macos.sh"),
    /\.agents|\.claude|\.grok|AGENTS.md|CLAUDE.md/,
  );
});

test("frozen release, independent checks and interrupted fake writer", async () => {
  const pair = { base: "M", head: "H" };
  const round = {
    ...pair,
    kind: "release",
    develop: "D",
    targets: ["one", "two"],
    accepted: "A",
  };
  const success = { ...pair, result: "success" };
  const live = {
    ...pair,
    target: "main",
    authorized: true,
    reviewed: success,
    audited: success,
    checks: { check: success, build: success },
    includedDevelop: "D",
    currentDevelop: "D+1",
    accepted: "A",
    verified: true,
    delivery: { one: "missing", two: "missing" },
  };
  for (const kind of ["feature", "sync"])
    assert.equal(
      next({ ...round, kind }, { ...live, target: "develop" }),
      "stop",
    );
  assert.equal(next({ ...round, accepted: null }, live), "merge");
  for (const delta of [
    { head: "bot" },
    { base: "new" },
    { includedDevelop: "D+1" },
    { checks: {} },
    { checks: { check: success, build: { ...success, result: "skipped" } } },
  ])
    assert.equal(next(round, { ...live, ...delta }), "review");
  const bot = { ...success, head: "bot" };
  assert.equal(
    next({ ...round, head: "bot" }, { ...live, head: "bot" }),
    "review",
  );
  assert.equal(
    next(
      { ...round, head: "bot", accepted: null },
      {
        ...live,
        reviewed: bot,
        audited: bot,
        head: "bot",
        checks: { check: bot, build: bot },
      },
    ),
    "merge",
  );
  assert.equal(next({ ...round, confirm: true }, live), "hold draft");
  assert.equal(
    next(round, { ...live, delivery: { one: "missing", two: "unknown" } }),
    "stop",
  );
  const sent = [];
  const claims = [2, 1].map((number) => ({
    repo: "stl",
    targets: round.targets,
    number,
  }));
  async function writer(claim) {
    const open = await Promise.resolve(structuredClone(claims));
    if (!ownsClaim(claim, open)) return;
    const action = next(round, live);
    if (action.startsWith("deliver ")) {
      const target = action.slice(8);
      sent.push(target);
      live.delivery[target] = "verified";
    }
  }
  await Promise.all(claims.map(writer));
  assert.deepEqual(sent, ["one"]);
  await writer(claims[1]);
  await writer(claims[1]);
  assert.deepEqual(sent, ["one", "two"]);
  assert.equal(next(round, live), "sync");
});

test("hidden duplicate registrations and redirected aliases fail", (t) => {
  const dir = temp(t);
  for (const file of ["AGENTS.md", "CLAUDE.md", ".agents", ".grok", ".claude"])
    cpSync(file, join(dir, file), { recursive: true });
  const alias = join(dir, ".codex/skills/other");
  mkdirSync(alias, { recursive: true });
  const file = join(alias, "SKILL.md");
  cpSync(join(dir, ".agents/skills/l-release/SKILL.md"), file);
  assert.throws(() => check(dir));
  writeFileSync(
    file,
    "---\nname: other\n---\nRead ../../../.agents/skills/l-release/SKILL.md",
  );
  assert.throws(() => check(dir));
});

test("apply rejects a new registry candidate before writing", async (t) => {
  const dir = temp(t);
  writeFileSync(join(dir, "pnpm-lock.yaml"), "");
  writeFileSync(
    join(dir, "package.json"),
    JSON.stringify({ dependencies: { "@takazudo/a": "1.0.0" } }),
  );
  const tree = inventory(dir);
  const plan = await resolveBumps([], tree, () => meta("1.1.0"));
  const before = snapshot(dir);
  await assert.rejects(
    resolveBumps(["--apply"], tree, () => meta("1.2.0"), plan),
    /drift/,
  );
  assert.deepEqual(snapshot(dir), before);
  await assert.rejects(
    resolveBumps(["--apply"], tree, () => meta("1.1.0")),
    /reviewed/,
  );
});

test("fresh checks cannot revive old review or audit", () => {
  const pair = { base: "M", head: "H" };
  for (const change of [{ head: "bot" }, { base: "M2" }]) {
    const current = { ...pair, ...change };
    const run = { ...current, result: "success" };
    const round = {
      kind: "release",
      targets: ["app"],
      develop: "D",
      ...current,
    };
    const live = {
      ...current,
      authorized: true,
      target: "main",
      includedDevelop: "D",
      checks: { check: run, build: run },
      reviewed: run,
      audited: run,
    };
    for (const key of ["reviewed", "audited"]) {
      for (const stale of [true, { ...pair, result: "success" }])
        assert.equal(next(round, { ...live, [key]: stale }), "review");
    }
    assert.equal(next(round, { ...live, cancelled: true }), "stop");
    assert.equal(next({ ...round, cancel: true }, live), "stop");
  }
});
