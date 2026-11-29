"""Offline signed-release and package-index controls for browser archive preparation."""

import hashlib
import runpy
import subprocess
import unittest
from pathlib import Path
from unittest.mock import patch

APT = runpy.run_path(str(Path(__file__).with_name("prepare-browser-apt.py")))
ORIGIN = "https://archive.ubuntu.com/ubuntu/"
SUITES = ("noble", "noble-updates")
KEYRING = "/test/ubuntu-archive-keyring.gpg"


class ArchiveProbe(unittest.TestCase):
    def test_signed_indexes_and_failures(self):
        for failure, expected in (
            ("", "ready"),
            ("release", "noble-updates release fetch: exit 100"),
            ("signature", "noble-updates release signature: exit 2"),
            ("suite", "noble-updates: incorrect signed suite"),
            ("missing-index", "noble-updates: missing signed package index"),
            ("wrong-index", "noble-updates package index fetch and hash: exit 100"),
            ("timeout", "noble-updates package index fetch and hash: timed out (exit 124)"),
        ):
            with self.subTest(failure=failure):
                completed = []

                def command(args, **options):
                    self.assertEqual(args[:3], ["timeout", "-k", "1s"])
                    self.assertEqual(args[4:7], ["prlimit", "--fsize=16777216", "--"])
                    self.assertTrue(options["check"])
                    tool, *arguments = args[7:]
                    if tool == "gpgv":
                        self.assertEqual(arguments[:3], ["--keyring", KEYRING, "--output"])
                        target, signed = arguments[-2:]
                        data = signed.read_bytes()
                        if not data.startswith(b"signed fixture\n"):
                            raise subprocess.CalledProcessError(2, args)
                        target.write_bytes(data.split(b"\n", 1)[1])
                        return
                    self.assertEqual(tool, "/usr/lib/apt/apt-helper")
                    self.assertIn("Acquire::Retries=0", arguments)
                    self.assertIn("Acquire::https::AllowRedirect=false", arguments)
                    url, target, *checksum = arguments[arguments.index("download-file") + 1:]
                    suite = target.parent.name
                    second = suite == SUITES[1]
                    digest = hashlib.sha256(("package index " + suite).encode()).hexdigest()
                    if target.name == "InRelease":
                        self.assertEqual(url, ORIGIN + "dists/" + suite + "/InRelease")
                        if second and failure == "release":
                            raise subprocess.CalledProcessError(100, args)
                        label = "other" if second and failure == "suite" else suite
                        index = "elsewhere" if second and failure == "missing-index" else "main/binary-amd64/Packages.xz"
                        signature = "unsigned" if second and failure == "signature" else "signed fixture"
                        target.write_text(f"{signature}\nSuite: {label}\nSHA256:\n {digest} 32 {index}\n")
                        return
                    self.assertEqual(url, ORIGIN + "dists/" + suite + "/" + "main/binary-amd64/Packages.xz")
                    self.assertEqual(checksum, ["SHA256:" + digest])
                    if second and failure in {"wrong-index", "timeout"}:
                        raise subprocess.CalledProcessError(100 if failure == "wrong-index" else 124, args)
                    completed.append(suite)

                with patch.object(subprocess, "check_output", return_value="amd64\n"), patch.object(subprocess, "run", command):
                    self.assertEqual(APT["probe_archive"](ORIGIN, SUITES, KEYRING), expected)
                self.assertEqual(completed, list(SUITES) if not failure else [SUITES[0]])


if __name__ == "__main__":
    unittest.main()
