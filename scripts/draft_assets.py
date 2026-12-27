"""Bind local release uploads to one draft ID across the native build."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys
from urllib.parse import quote

RELEASES = "repos/Takazudo/zudo-stl-fix/releases"


def api(*args):
    return subprocess.check_output(["gh", "api", *args], text=True)


def validate(row, tag, head, expected=None):
    if (row["draft"] is not True or row["tag_name"] != tag
            or row["target_commitish"] != head or type(row["id"]) is not int
            or (expected is not None and row["id"] != expected)):
        raise SystemExit("Draft identity, publication state or target changed")
    return row["id"]


def find(tag, head):
    # Listing failure must never be interpreted as permission to create.
    lines = api(RELEASES, "--paginate", "--jq", ".[] | @json").splitlines()
    matches = [row for row in map(json.loads, lines) if row["tag_name"] == tag]
    if len(matches) > 1:
        raise SystemExit("Ambiguous release tag")
    return validate(matches[0], tag, head) if matches else None


def upload(tag, head, initial, paths):
    expected = None if initial == "absent" else int(initial)
    if find(tag, head) != expected:
        raise SystemExit("Release changed during build")
    if expected is None:
        created = api(RELEASES, "-F", "draft=true", "-f", f"tag_name={tag}",
                      "-f", f"target_commitish={head}", "-f", f"name=zudo-stl-fix {tag}",
                      "-f", "body=macOS 27 or later on Apple silicon (arm64). "
                      "Ad hoc signed only, no Developer ID or notarization. "
                      "Built locally with scripts/release-macos-local.sh. See BUILD-INFO.txt.")
        expected = validate(json.loads(created), tag, head)

    digests = {}
    for path in paths:
        with path.open("rb") as stream:
            digests[path.name] = "sha256:" + hashlib.file_digest(stream, "sha256").hexdigest()

    for path in paths:
        row = json.loads(api(f"{RELEASES}/{expected}"))
        validate(row, tag, head, expected)
        present = set()
        for asset in row["assets"]:
            name = asset["name"]
            if (name in present or name not in digests or asset["state"] != "uploaded"
                    or asset.get("digest") != digests[name]):
                raise SystemExit(f"Unverified draft asset: {name}")
            present.add(name)
        if path.name in present:
            continue
        # POST by pinned ID. A duplicate name fails without deleting the original.
        api(f"https://uploads.github.com/{RELEASES}/{expected}/assets?name={quote(path.name)}",
            "--method", "POST", "-H", "Content-Type: application/octet-stream",
            "--input", str(path))


if __name__ == "__main__":
    tag, head, *args = sys.argv[1:]
    if not args:
        print(find(tag, head) or "absent")
    else:
        upload(tag, head, args[0], list(map(Path, args[1:])))
