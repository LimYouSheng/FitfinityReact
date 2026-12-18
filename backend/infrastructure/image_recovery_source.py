"""Prepare immutable original application source while retaining current recovery operators."""

import hashlib
import shutil
import subprocess

from hosting_frontend import source_check
from image_recovery import candidate_binding
from operator_checks import require


def source_files(repo, source):
    """Hash all original backend bytes after checking the complete Git tree."""
    inventory = source_check(repo, source)
    return {
        name: hashlib.sha256((repo / name).read_bytes()).hexdigest()
        for name in inventory["files"]
        if name.startswith("backend/")
    }


def prepare(repo, destination, producer, material, profile):
    """Create an isolated original-source checkout; never switch the operator checkout."""
    checkout(repo, destination, producer["source_sha"])
    files = source_files(destination, producer["source_sha"])
    candidate_binding(material["candidate"], producer, profile, files)
    require(
        (repo / "package-lock.json").read_bytes()
        == (destination / "package-lock.json").read_bytes()
        and (repo / "node_modules").is_dir()
        and not (repo / "node_modules").is_symlink(),
        "Retained application dependencies differ",
    )
    shutil.copytree(repo / "node_modules", destination / "node_modules", symlinks=True)
    source_check(destination, producer["source_sha"])


def checkout(repo, destination, source):
    """Read original application bytes in isolation from the current operator checkout."""
    require(not destination.exists(), "Retained source destination already exists")
    result = subprocess.run(
        [
            "git",
            "-C",
            str(repo),
            "worktree",
            "add",
            "--detach",
            str(destination),
            source,
        ],
        capture_output=True,
        timeout=90,
    )
    require(result.returncode == 0, "Cannot prepare retained source checkout")
