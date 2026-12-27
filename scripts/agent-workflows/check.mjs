import { lstatSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import assert from "node:assert/strict";

export const names = [
  "l-release",
  "l-release-audit",
  "l-release-recover",
  "l-zudo-bump",
  "l-deps-bump",
];
export function check(base = ".", write = false) {
  const stat = (path) => lstatSync(path, { throwIfNoEntry: false });
  function regular(file, generate) {
    let path = base;
    for (const part of file.split("/")) {
      path = join(path, part);
      assert(!stat(path)?.isSymbolicLink(), path);
    }
    if (generate && write) {
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, generate);
    }
    assert(stat(path)?.isFile(), file);
    return readFileSync(path, "utf8");
  }
  for (const scope of ["", "doc/", "tools/", "tools/deploy/"]) {
    if (
      scope &&
      !["AGENTS.md", "CLAUDE.md"].some((f) => stat(join(base, scope + f)))
    )
      continue;
    const body = regular(scope + "AGENTS.md");
    assert(body.trim() && !/^\s*@.*(?:CLAUDE|AGENTS)\.md/im.test(body), scope);
    assert.equal(regular(scope + "CLAUDE.md"), "@AGENTS.md\n");
  }
  const bodies = new Set();
  for (const name of names) {
    const source = ".agents/skills/" + name + "/SKILL.md";
    const body = regular(source);
    assert(body.startsWith("---\nname: " + name + "\ndescription: "));
    const description = body.split("\n")[2];
    const content = body.split("\n---\n")[1]?.trim();
    assert(
      content &&
        !bodies.has(content) &&
        !content.includes("../../../.agents/skills/"),
      source,
    );
    bodies.add(content);
    for (const client of [".claude", ".grok", ".codex", ".agents"]) {
      for (const entry of [
        name,
        ...(name === "l-release" ? ["l-make-release"] : []),
      ]) {
        const file = client + "/skills/" + entry + "/SKILL.md";
        if (file === source) continue;
        if (
          client === ".codex" ||
          client === ".agents" ||
          (entry !== name && client !== ".claude")
        ) {
          assert(!stat(join(base, file)), file);
          continue;
        }
        const adapter = [
          "---",
          "name: " + entry,
          description,
          "user-invocable: true",
          ...(name === "l-release-audit"
            ? []
            : ["disable-model-invocation: true"]),
          "---",
          "",
          "Read ../../../" + source + " (repository root: " + source + ").",
          "Stop if missing. Follow that file with all original arguments unchanged: $ARGUMENTS",
          "",
        ].join("\n");
        assert.equal(regular(file, adapter), adapter, file);
      }
    }
  }
}
if (import.meta.main) check(".", process.argv.includes("--write"));
