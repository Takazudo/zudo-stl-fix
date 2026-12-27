// A decision model for a reviewed round. No GitHub, registry or filesystem writes.
// Each independent writer reads the complete open claim list after claiming.
export function ownsClaim(claim, open) {
  const contenders = open.filter(
    (other) =>
      other.repo === claim.repo &&
      other.targets.some((t) => claim.targets.includes(t)),
  );
  return (
    claim.number === Math.min(...contenders.map((x) => x.number)) &&
    contenders.some((x) => x.number === claim.number)
  );
}

export function next(round, live) {
  if (
    round.cancel ||
    round.cancelled ||
    live.cancel ||
    live.cancelled ||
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
    [live.reviewed, live.audited].some(
      (proof) =>
        proof?.head !== round.head ||
        proof?.base !== round.base ||
        proof?.result !== "success",
    )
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
