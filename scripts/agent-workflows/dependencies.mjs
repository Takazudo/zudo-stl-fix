import { spawnSync } from "node:child_process";
import { inventory, resolveBumps } from "./resolve-bumps.mjs";

export function classify({ status, stdout, error }) {
  if (!error && [0, 1].includes(status)) {
    try {
      const report = JSON.parse(stdout);
      const counts = report.metadata?.vulnerabilities;
      if (!report.error && counts && typeof counts === "object") {
        const total =
          counts.total ??
          ["info", "low", "moderate", "high", "critical"].reduce(
            (n, key) => n + counts[key],
            0,
          );
        if (
          Number.isInteger(total) &&
          (total > 0 || (status === 0 && total === 0))
        )
          return { state: total ? "advisories" : "clear", report };
      }
    } catch {
      /* Native errors can be plain text. */
    }
  }
  return { state: "unavailable", status };
}

function audit({ dir, manager }) {
  if (!["npm", "pnpm"].includes(manager))
    throw Error("review native audit for " + dir);
  return classify(
    spawnSync(manager, ["audit", "--json"], {
      cwd: dir,
      encoding: "utf8",
      maxBuffer: 16 * 1024 * 1024,
    }),
  );
}

// The caller owns reconciliation, approval, installs and checks. CLI only plans.
export async function composite({
  tree = inventory(),
  read = audit,
  resolve = resolveBumps,
  dryRun = true,
  reviewAndApply,
} = {}) {
  const reports = () => tree.roots.map((root) => ({ root, ...read(root) }));
  const before = reports();
  const firstParty = await resolve(["all", "--dry-run"], tree);
  const blocked = before.some((x) => x.state === "unavailable");
  if (dryRun || blocked || !reviewAndApply)
    return { before, firstParty, blocked };
  await reviewAndApply({ tree, before, firstParty });
  const after = reports();
  return {
    before,
    firstParty,
    after,
    blocked: after.some((x) => x.state === "unavailable"),
  };
}
if (import.meta.main) console.log(JSON.stringify(await composite(), null, 2));
