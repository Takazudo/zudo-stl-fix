import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const ignored =
  /^(node_modules|vendor|dist|build|out|coverage|cache|fixtures?|__fixtures__|artifacts|target|generated|local-output)$/;
const locks = new Map([
  ["pnpm-lock.yaml", "pnpm"],
  ["package-lock.json", "npm"],
  ["yarn.lock", "yarn"],
]);
const fields = [
  "dependencies",
  "devDependencies",
  "optionalDependencies",
  "peerDependencies",
];

export function inventory(base = ".") {
  const inputs = {};
  const roots = [],
    manifests = [],
    review = [];
  function visit(dir, root) {
    const entries = readdirSync(dir, { withFileTypes: true });
    const files = entries.filter((e) => e.isFile()).map((e) => e.name);
    for (const name of files.filter(
      (name) =>
        locks.has(name) ||
        [
          "package.json",
          "pnpm-workspace.yaml",
          "ZUDO_DEPS_PINS.md",
          ".npmrc",
        ].includes(name),
    )) {
      const file = join(dir, name);
      inputs[file] = createHash("sha256")
        .update(readFileSync(file))
        .digest("hex");
    }
    const managers = files.filter((f) => locks.has(f));
    if (managers.length > 1) throw Error("ambiguous locks in " + dir);
    if (managers.length) {
      root = { dir, manager: locks.get(managers[0]) };
      roots.push(root);
    }
    if (files.includes("package.json")) {
      const file = join(dir, "package.json");
      const source = readFileSync(file, "utf8");
      const data = JSON.parse(source);
      if (!data || typeof data !== "object" || Array.isArray(data))
        throw Error("invalid manifest " + file);
      for (const field of fields) {
        if (
          field in data &&
          (!data[field] ||
            typeof data[field] !== "object" ||
            Array.isArray(data[field]))
        )
          throw Error("invalid " + field + " in " + file);
      }
      manifests.push({ file, source, data, root });
      for (const key of [
        "overrides",
        "resolutions",
        "catalog",
        "catalogs",
        "pnpm",
      ]) {
        if (data[key]) review.push({ file, key, value: data[key] });
      }
    }
    for (const name of ["pnpm-workspace.yaml", "ZUDO_DEPS_PINS.md"]) {
      if (files.includes(name))
        review.push({
          file: join(dir, name),
          key: name.endsWith("yaml") ? "catalogs and overrides" : "pins",
        });
    }
    for (const entry of entries) {
      if (
        !entry.isDirectory() ||
        /^(\.git|\.venv|\.cache|\.build|\.zfb.*|\.cloudflare|\.zudo-doc|\.pnpm.*|\.wrangler|\.next)$/.test(
          entry.name,
        )
      )
        continue;
      const path = join(dir, entry.name);
      if (/^(templates?|examples?|generated|vendor)$/.test(entry.name))
        review.push({ path, key: entry.name });
      if (
        !ignored.test(entry.name) &&
        !/^(templates?|examples?)$/.test(entry.name) &&
        !existsSync(join(path, ".git"))
      )
        visit(path, root);
    }
  }
  visit(base);
  return { roots, manifests, review, inputs, base };
}

const version =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([\w.-]+))?(?:\+[\da-zA-Z-]+(?:\.[\da-zA-Z-]+)*)?$/;
function parse(value) {
  const match = typeof value === "string" && value.match(version);
  if (!match) return;
  const pre = match[4]?.split(".");
  if (pre?.some((x) => !x || x.includes("_") || /^0\d+$/.test(x))) return;
  return { value, core: match.slice(1, 4), pre };
}
function compare(a, b) {
  function ids(x, y) {
    for (let i = 0; i < Math.min(x.length, y.length); i++) {
      if (x[i] === y[i]) continue;
      const n = /^\d+$/.test(x[i]),
        m = /^\d+$/.test(y[i]);
      if (n && m) return BigInt(x[i]) > BigInt(y[i]) ? 1 : -1;
      if (n !== m) return n ? -1 : 1;
      return x[i] > y[i] ? 1 : -1;
    }
    return x.length - y.length;
  }
  return (
    ids(a.core, b.core) ||
    (a.pre && b.pre ? ids(a.pre, b.pre) : Number(!a.pre) - Number(!b.pre))
  );
}

function candidate(current, metadata) {
  const tags = metadata["dist-tags"];
  const versions = Object.keys(metadata.versions).map(parse).filter(Boolean);
  const latest = parse(tags.latest);
  if (!current.pre) {
    if (
      !latest ||
      latest.pre ||
      !Object.hasOwn(metadata.versions, latest.value)
    )
      throw Error("invalid stable latest");
    return { target: latest, reason: "stable latest" };
  }
  const line = current.pre[0];
  const same = versions.filter(
    (v) => v.pre?.[0] === line && v.core.join(".") === current.core.join("."),
  );
  const target = same.sort(compare).at(-1);
  const graduated = versions.some((v) => !v.pre && compare(v, current) >= 0);
  if (!target && !graduated) throw Error("missing prerelease line");
  return {
    target: target ?? current,
    reason: "same prerelease line",
    graduated,
    stale: tags[line] !== target?.value,
  };
}

async function registry(name) {
  const response = await fetch(
    "https://registry.npmjs.org/" + encodeURIComponent(name),
    { signal: AbortSignal.timeout(30000) },
  );
  if (!response.ok) throw Error(name + " lookup " + response.status);
  return response.json();
}

export async function resolveBumps(
  args = [],
  tree = inventory(),
  lookup = registry,
  reviewed,
) {
  const filters = args.filter((x) => !x.startsWith("--") && x !== "all");
  if (
    args.some(
      (x) =>
        x.startsWith("--") && !["--json", "--apply", "--dry-run"].includes(x),
    )
  )
    throw Error("unknown option");
  const changes = [],
    review = [...tree.review],
    cache = new Map(),
    matched = new Set();
  const edits = new Map();
  for (const manifest of tree.manifests) {
    const { file, data, root } = manifest;
    for (const field of fields) {
      for (const [name, from] of Object.entries(data[field] ?? {})) {
        if (field === "peerDependencies" && !name.startsWith("@takazudo/"))
          review.push({
            file,
            field,
            name,
            from,
            reason: "check peer compatibility",
          });
        if (
          !name.startsWith("@takazudo/") ||
          (filters.length && !filters.includes(name))
        )
          continue;
        matched.add(name);
        const row = { file, field, name, from, root: root?.dir };
        if (typeof from !== "string") throw Error("invalid spec in " + file);
        const prefix = from.match(/^[~^]?/)[0];
        const current = parse(from.slice(prefix.length));
        if (!current || field === "peerDependencies" || !root) {
          review.push({
            ...row,
            reason:
              field === "peerDependencies"
                ? "check peer compatibility"
                : "preserve spec or unowned root",
          });
          continue;
        }
        if (!cache.has(name)) cache.set(name, await lookup(name));
        const { target, reason, graduated, stale } = candidate(
          current,
          cache.get(name),
        );
        if (stale)
          review.push({ ...row, reason: "stale or missing channel tag" });
        if (graduated) {
          review.push({
            ...row,
            reason: "graduation decision required",
            candidate: target.value,
          });
          continue;
        }
        if (compare(target, current) < 0)
          review.push({ ...row, reason: "stale tag, no downgrade" });
        if (compare(target, current) <= 0) continue;
        const to = prefix + target.value;
        changes.push({ ...row, to, reason });
        if (!edits.has(manifest)) edits.set(manifest, structuredClone(data));
        edits.get(manifest)[field][name] = to;
      }
    }
  }
  if (filters.some((f) => !matched.has(f)))
    throw Error("unknown exact package filter");
  const apply = args.includes("--apply") && !args.includes("--dry-run");
  const plan = JSON.parse(
    JSON.stringify({
      roots: tree.roots,
      inputs: tree.inputs,
      filters,
      changes,
      review,
      apply: false,
    }),
  );
  if (apply) {
    if (review.some((x) => x.reason?.includes("decision")))
      throw Error("resolve graduation first");
    if (!reviewed) throw Error("a reviewed JSON plan is required");
    if (
      !isDeepStrictEqual(plan, reviewed) ||
      !isDeepStrictEqual(inventory(tree.base).inputs, plan.inputs)
    )
      throw Error("plan drift: review again");
    for (const { file, source } of edits.keys())
      if (readFileSync(file, "utf8") !== source)
        throw Error("manifest changed");
    for (const [{ file, source }, data] of edits)
      writeFileSync(
        file,
        JSON.stringify(data, null, source.match(/\n([ \t]+)/)?.[1] ?? 2) + "\n",
      );
  }
  return { ...plan, apply };
}
if (import.meta.main) {
  const args = process.argv.slice(2);
  if (
    args.includes("--apply") &&
    !args.includes("--dry-run") &&
    process.stdin.isTTY
  )
    throw Error("pass reviewed JSON on stdin");
  const reviewed =
    args.includes("--apply") && !args.includes("--dry-run")
      ? JSON.parse(readFileSync(0, "utf8"))
      : undefined;
  const result = await resolveBumps(args, undefined, undefined, reviewed);
  if (process.argv.includes("--json"))
    console.log(JSON.stringify(result, null, 2));
  else {
    console.table(result.roots);
    console.table(result.changes);
    console.table(result.review);
  }
}
