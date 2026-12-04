"""Skip screenshot rendering only when every changed path is control-plane-only."""

import argparse
import os
import re
import subprocess
from pathlib import Path

from ci_scope import application_input

OWNER = "backend/infrastructure/visual_scope.py"


def needs_screenshots(paths):
    """Unknown, application and scope-policy changes retain full visual verification."""
    return any(path == OWNER or application_input(path) for path in paths)


def changed_paths(base, head):
    """Inspect additions and deletions; disable rename folding so both paths are checked."""
    if (
        not all(re.fullmatch(r"[a-f0-9]{40}", value or "") for value in (base, head))
        or base == "0" * 40
    ):
        return None
    result = subprocess.run(
        ["git", "diff", "--name-only", "--no-renames", "-z", base, head, "--"],
        capture_output=True,
        check=True,
    )
    return [path.decode("utf-8") for path in result.stdout.split(b"\0") if path]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base", required=True)
    parser.add_argument("--head", required=True)
    args = parser.parse_args()
    paths = changed_paths(args.base, args.head)
    required = paths is None or needs_screenshots(paths)
    with Path(os.environ["GITHUB_OUTPUT"]).open("a") as output:
        output.write(f"required={str(required).lower()}\n")
    print(
        "Screenshot rendering required"
        if required
        else "Screenshot rendering skipped: control-plane-only changes"
    )


if __name__ == "__main__":
    main()
