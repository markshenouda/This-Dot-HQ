#!/usr/bin/env python3
"""Slice every generated 2x2 character sheet into runtime sprites.

Run from the repo root:
    python3 scripts/build_character_assets.py

The model returns four views on a transparent or flat-key background. The
processor normalises feet, alpha-cleans the rim light, mirrors the clean side
profile for the left view, and writes front/back/left/right + a portrait.
"""
from __future__ import annotations

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(Path(__file__).resolve().parent))

from process_character_sheet import process_sheet  # noqa: E402

SHEETS: list[tuple[str, str]] = [
    ("michael-sheet.png", "npc-michael"),
    ("npc-dwight-sheet.png", "npc-dwight"),
    ("npc-pam-sheet-v2.png", "npc-pam"),
    ("npc-jim-sheet.png", "npc-jim"),
    ("player-manager-sheet.png", "player-manager"),
    ("player-assistant-sheet.png", "player-assistant"),
    ("player-receptionist-sheet.png", "player-receptionist"),
    ("player-sales-sheet.png", "player-sales"),
]


def main() -> None:
    source_dir = ROOT / "art" / "source" / "characters"
    output_dir = ROOT / "client" / "public" / "assets" / "characters"

    for filename, key in SHEETS:
        source = source_dir / filename
        if not source.exists():
            raise SystemExit(f"missing source sheet: {source}")
        process_sheet(source, output_dir / key, key)
        # Review files are useful while iterating; keep runtime folders lean.
        for review in ("contact.png", "meta.json"):
            review_path = output_dir / key / review
            if review_path.exists():
                review_path.unlink()
        print(f"built {key}")


if __name__ == "__main__":
    main()
