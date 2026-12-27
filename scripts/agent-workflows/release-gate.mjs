// A decision model for a reviewed round. No GitHub, registry or filesystem writes.
export function next(round, live) {
  if (
    !round.targets?.length ||
    !live.checks ||
    round.kind !== "release" ||
    live.target !== "main" ||
    !live.authorized
  )
    return "stop";
  if (
    !round.head ||
    !round.base ||
    !round.develop ||
    live.head !== round.head ||
    live.base !== round.base ||
    live.includedDevelop !== round.develop ||
    !live.reviewed ||
    !live.audited
  )
    return "review";
  for (const name of ["check", "build", ...(live.required ?? [])]) {
    const run = live.checks[name];
    if (
      run?.result !== "success" ||
      run.head !== round.head ||
      run.base !== round.base
    )
      return "review";
  }
  if (!round.accepted) return "merge";
  if (!live.delivery || live.accepted !== round.accepted || !live.verified)
    return "stop";
  const pending = [];
  for (const name of round.targets) {
    const state = live.delivery[name];
    if (state === "missing") pending.push(name);
    else if (state !== "verified") return "stop";
  }
  if (!pending.length) return live.synced ? "done" : "sync";
  return round.confirm ? "hold draft" : "deliver " + pending[0];
}

if (import.meta.main) {
  const { readFileSync } = await import("node:fs");
  const { round, live } = JSON.parse(readFileSync(0, "utf8"));
  console.log(next(round, live));
}
