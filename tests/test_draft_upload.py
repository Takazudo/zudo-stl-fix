"""Exercise the release shell with no native build, network or real credentials."""
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest


class DraftUpload(unittest.TestCase):
    def run_helper(self, mode):
        with tempfile.TemporaryDirectory() as d:
            root = Path(d)
            scripts = root / "scripts"
            scripts.mkdir()
            for name in ("release-macos-local.sh", "draft_assets.py"):
                if (Path("scripts") / name).exists():
                    shutil.copy(Path("scripts") / name, scripts)
            (scripts / "verify_release_asset.py").touch()
            (scripts / "build-macos.sh").write_text(
                'touch built; echo "Local archive (not notarized or released): built"\n')
            for name, body in {
                "plutil": "echo 1.0.0",
                "git": """case "$1" in
                rev-parse) echo abc ;;
                branch) echo origin/main ;;
                esac""",
                "gh": r"""if [[ $1 == release ]]; then
                  if [[ $2 == view ]]; then echo 'true abc'; else echo "$*" >> writes; fi
                  exit
                fi
                if [[ $* == *uploads.github.com* ]]; then
                  echo "$*" >> writes
                  echo '{}'
                  exit
                fi
                id=7; draft=true; target=abc
                if [[ -f built ]]; then
                  case $MODE in
                  published) draft=false ;;
                  replaced) id=8 ;;
                  retargeted) target=xyz ;;
                  esac
                fi
                digest=$(shasum -a 256 /dev/null | cut -d' ' -f1)
                if [[ $MODE == mismatch ]]; then digest=bad; fi
                row=$(printf '{"id":%s,"draft":%s,"tag_name":"v1.0.0","target_commitish":"%s","assets":[{"name":"zudo-stl-fix-1.0.0-macos-arm64.zip","state":"uploaded","digest":"sha256:%s"}]}' "$id" "$draft" "$target" "$digest")
                if [[ $MODE == between ]]; then
                  if [[ -f writes ]]; then
                    row=${row/true/false}
                  else
                    row=$(echo "$row" | sed 's/"assets":.*/"assets":[]}/')
                  fi
                fi
                echo "$row" """,
            }.items():
                path = root / name
                path.write_text("#!/bin/bash\n" + body)
                path.chmod(0o755)
            result = subprocess.run(
                ["bash", "scripts/release-macos-local.sh", "--upload", "v1.0.0"],
                cwd=root, capture_output=True, text=True,
                env={"PATH": d + ":" + os.environ["PATH"], "MODE": mode, "PYTHON": "python3"})
            writes = root / "writes"
            return result, writes.read_text().splitlines() if writes.exists() else []

    def test_mid_build_change_blocks_upload(self):
        for mode in ("published", "replaced", "retargeted", "mismatch"):
            with self.subTest(mode=mode):
                result, writes = self.run_helper(mode)
                self.assertEqual(writes, [])
                self.assertNotEqual(result.returncode, 0)

    def test_publication_between_uploads(self):
        result, writes = self.run_helper("between")
        self.assertNotEqual(result.returncode, 0)
        self.assertEqual(len(writes), 1)
        self.assertIn("/releases/7/assets?name=", writes[0])
        self.assertNotIn(".sha256", writes[0])

    def test_matching_partial_draft(self):
        result, writes = self.run_helper("partial")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(len(writes), 1)
        self.assertIn("/releases/7/assets?name=zudo-stl-fix-1.0.0-macos-arm64.zip.sha256", writes[0])
        self.assertNotIn("--clobber", writes[0])
