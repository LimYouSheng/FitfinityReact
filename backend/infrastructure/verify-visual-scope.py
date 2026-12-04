"""Verify visual scope defaults to rendering and accounts for deletions and renames."""

import os
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

from visual_scope import changed_paths, main, needs_screenshots


class VisualScopeTests(unittest.TestCase):
    def test_control_plane_only_changes_skip_rendering(self):
        self.assertFalse(
            needs_screenshots(
                [
                    "backend/infrastructure/release_health.py",
                    "backend/infrastructure/release_inline.py",
                    "backend/scripts/verify-infrastructure.py",
                    ".github/workflows/aws-release.yml",
                    "docs/deployment/workflows/index.md",
                    "PROGRESS.md",
                ]
            )
        )

    def test_ui_unknown_and_policy_changes_render(self):
        for path in (
            "src/App.jsx",
            "src/styles.css",
            "public/logo.svg",
            "package-lock.json",
            "tests/visual/button.png",
            "unclassified.txt",
            ".github/workflows/ui-visual.yml",
            "backend/infrastructure/visual_scope.py",
            "backend/infrastructure/ci_scope.py",
        ):
            with self.subTest(path=path):
                self.assertTrue(needs_screenshots(["docs/readme.md", path]))

    def test_git_diff_retains_both_rename_paths_and_deleted_ui(self):
        with patch(
            "visual_scope.subprocess.run",
            return_value=SimpleNamespace(stdout=b"src/old.css\0docs/new.md\0"),
        ) as run:
            paths = changed_paths("a" * 40, "b" * 40)
        self.assertIn("--no-renames", run.call_args.args[0])
        self.assertEqual(paths, ["src/old.css", "docs/new.md"])
        self.assertTrue(needs_screenshots(paths))
        self.assertIsNone(changed_paths("0" * 40, "b" * 40))

    def test_cli_publishes_decision_and_unknown_base_requires_rendering(self):
        with tempfile.TemporaryDirectory() as directory:
            output = Path(directory) / "output"
            with (
                patch.dict(os.environ, {"GITHUB_OUTPUT": str(output)}),
                patch("sys.argv", ["visual_scope.py", "--base", "", "--head", "b" * 40]),
            ):
                main()
            self.assertEqual(output.read_text(), "required=true\n")
