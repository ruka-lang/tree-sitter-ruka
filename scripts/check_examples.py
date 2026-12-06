"""Checks that every ```ruka block in the given markdown files parses.

Usage: python3 scripts/check_examples.py ../ruka/docs/reference.md [more.md …]

A block is tried as a whole file first. Blocks that show statements rather
than declarations are tried again inside a function body. `...` placeholders
are read as a value. Exits non-zero when a block fails.
"""

import re
import subprocess
import sys
import tempfile
from pathlib import Path

GRAMMAR_ROOT = Path(__file__).resolve().parent.parent


def parses(source: str) -> bool:
    with tempfile.NamedTemporaryFile("w", suffix=".ruka", delete=False) as file:
        file.write(source)

    result = subprocess.run(
        ["tree-sitter", "parse", "--quiet", file.name],
        cwd=GRAMMAR_ROOT,
        capture_output=True,
        text=True,
    )
    Path(file.name).unlink()

    # With --quiet the CLI prints a line only for a file with errors.
    return result.returncode == 0 and "ERROR" not in result.stdout and "MISSING" not in result.stdout


def check(path: Path) -> int:
    blocks = re.findall(r"```ruka\n(.*?)```", path.read_text(), re.S)
    failures = 0

    for index, block in enumerate(blocks, start=1):
        source = block.replace("...", "0")
        as_statements = "const example = () {\n" + source + "\n}\n"

        if parses(source) or parses(as_statements):
            continue

        failures += 1
        print(f"{path}: block {index} does not parse:\n{block}")

    print(f"{path}: {len(blocks)} blocks, {failures} failed")
    return failures


if __name__ == "__main__":
    total = sum(check(Path(argument)) for argument in sys.argv[1:])
    sys.exit(1 if total else 0)
