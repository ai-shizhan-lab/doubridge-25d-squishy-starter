#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Dynamic CJK Font Subsetter for DouBridge / H5 Mini-Apps.
Scans all target JS files, harvests every rendered character, and outputs a
compact TTF subset (~50-250 KB instead of 10+ MB) with zero missing glyph boxes.

Usage:
    python tools/subset_cjk_font.py \
        --font /path/to/SourceHanSansCN-Bold.ttf \
        --src starter_mobile \
        --out starter_mobile/fonts/NotoSansSC-Subset.ttf
"""

from __future__ import annotations

import argparse
from pathlib import Path
from fontTools import subset

BASE_CHARS = (
    "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789"
    " ·.,!?！？，。：:;+-×÷/→←↺✓○●()（）[]【】#%&@~｜|"
)
SKIP_DIRS = {"vendor", "node_modules", ".git", ".dy", ".douyin-interact-bridge-cli"}


def harvest_chars(src_dir: Path, extra_text: str = "") -> str:
    collected = set(BASE_CHARS) | set(extra_text)
    for path in sorted(src_dir.rglob("*.js")):
        if any(part in SKIP_DIRS for part in path.relative_to(src_dir).parts):
            continue
        text = path.read_text(encoding="utf-8")
        for ch in text:
            cp = ord(ch)
            if 0x20 <= cp <= 0x7E or (0x00A0 <= cp <= 0xFFFF):
                collected.add(ch)
    return "".join(sorted(collected))


def main() -> int:
    parser = argparse.ArgumentParser(description="Harvest JS characters and subset a CJK TTF font.")
    parser.add_argument("--font", type=Path, required=True, help="Source full CJK TTF/OTF font file")
    parser.add_argument("--src", type=Path, required=True, help="Project directory containing JS sources")
    parser.add_argument("--out", type=Path, required=True, help="Output subset TTF path")
    parser.add_argument("--extra", type=str, default="", help="Optional extra characters to include")
    args = parser.parse_args()

    if not args.font.exists():
        raise SystemExit(f"Source font not found: {args.font}")
    if not args.src.exists():
        raise SystemExit(f"Source directory not found: {args.src}")

    chars = harvest_chars(args.src, args.extra)
    args.out.parent.mkdir(parents=True, exist_ok=True)

    opts = subset.Options()
    opts.layout_features = ["*"]
    opts.desubroutinize = True
    font = subset.load_font(str(args.font), opts)
    subsetter = subset.Subsetter(options=opts)
    subsetter.populate(text=chars)
    subsetter.subset(font)
    subset.save_font(font, str(args.out), opts)
    print(f"[SUBSET OK] {args.out} ({args.out.stat().st_size} B, {len(chars)} unique chars)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
