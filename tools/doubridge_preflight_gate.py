#!/usr/bin/env python3
# -*- coding: utf-8 -*-
r"""
DouBridge Thin-Prompt Thick-Gate Preflight Scanner v3 (Pure Python stdlib)
Exit code 0 = PASS (0 violations)
Exit code 1 = FAIL (prints exact rule, file, line & snippet)

Checks:
1. [DOM_LEAK]       No business DOM elements or HTML tags outside single <canvas> & SDK script
2. [FORBIDDEN_API]  No OscillatorNode, createMediaElementSource, createConicGradient, ctx.clip,
                    isPointInPath, localStorage, IndexedDB, sessionStorage, BigInt / \d+n,
                    ??=, event.canvasX/Y, fetch/XHR/WS, http(s):// links, tt.*, shadowBlur,
                    ResizeObserver, dy.vibrateShort, or mixed pointerdown+click in one file
                    (scanned on comment-stripped JS; third-party vendor/ JS skipped for lint)
3. [FONT_REDLINE]   All JS font sizes >= --min-font (default 28 for 1080x1920 Canvas 2D;
                    pass --min-font 8 for CSS-pixel DPR-scaled Three.js/logical-viewport HUDs)
4. [ASSET_REDLINE]  No .webp/.woff2/.ogg/.wav/.m4a/.mp4; all PNG/JPG <= 2048px; JS/JSON <= 16 MiB;
                    optional --zip < 50 MiB
5. [COVER_REDLINE]  When --cover: exists, < 10 MiB, exact 1080x1920 pixels (note: Douyin 3:4
                    publish thumbnail center-crops y=240..1680); when --cover-cta: 1..4 chars
6. [CHECK_JSON]     When --check-json: ok==True, errors==[], no api.ignored/api.runtime-filtered warnings,
                    no sampling_budget limit_reason, and draw_calls <= 800
7. [SENSITIVE_WORD] Zero banned review/competitor terms in UI copy & JS comments
8. [FEED_ONLY]      When --feed-only: openplay.json customDetailEntryButton=true, no detailEntry,
                    no dy.enterDetail / dy.setBtnVisibility calls
9. [REAL_DEVICE]    Real-phone touch & entry transition contracts:
                    - customDetailEntryButton=false must not keep leftover dy.enterDetail() calls
                    - dy.onTouchStart accessing clientX/pageX must include screenX/screenY fallback
                    - No dual-stack dy.onTouchStart + pointerdown + dy.enterDetail() in one file
                    - No silent empty .catch(() => {}) swallowing dy.enterDetail() rejections
"""

from __future__ import annotations

import argparse
import json
import re
import struct
import sys
from pathlib import Path

SKIP_DIRS = {".douyin-interact-bridge-cli", "node_modules", ".git", "__pycache__", ".dy"}
VENDOR_LINT_SKIP_DIRS = {"vendor"}
SKIP_FILES = {"douyin-interact-bridge-sdk.js", "dy.d.ts"}

FORBIDDEN_EXTS = {".webp", ".woff2", ".ogg", ".wav", ".m4a", ".mp4"}

FORBIDDEN_API_PATTERNS: list[tuple[str, re.Pattern[str]]] = [
    ("OscillatorNode", re.compile(r"\bOscillatorNode\b")),
    ("createOscillator", re.compile(r"\bcreateOscillator\s*\(")),
    ("createMediaElementSource", re.compile(r"\bcreateMediaElementSource\s*\(")),
    ("createConicGradient", re.compile(r"\bcreateConicGradient\s*\(")),
    ("ctx.clip", re.compile(r"\.clip\s*\(")),
    ("isPointInPath", re.compile(r"\bisPointInPath\s*\(")),
    ("localStorage", re.compile(r"\blocalStorage\b")),
    ("sessionStorage", re.compile(r"\bsessionStorage\b")),
    ("IndexedDB", re.compile(r"\bindexedDB\b|\bIndexedDB\b")),
    ("BigInt", re.compile(r"\bBigInt\b|\b\d+n\b")),
    ("nullish_assign", re.compile(r"\?\?=")),
    ("event_canvasXY", re.compile(r"\.canvas[XY]\b")),
    ("network_api", re.compile(r"\bfetch\s*\(|\bXMLHttpRequest\b|\bWebSocket\b")),
    ("external_url", re.compile(r"https?://")),
    ("legacy_tt", re.compile(r"\btt\.")),
    ("shadowBlur", re.compile(r"\bshadowBlur\b")),
    ("ResizeObserver", re.compile(r"\bResizeObserver\b")),
    ("dy.vibrateShort", re.compile(r"\bdy\.vibrateShort\b")),
]

DOM_JS_PATTERNS: list[tuple[str, re.Pattern[str]]] = [
    ("dom_create", re.compile(r"createElement\s*\(\s*['\"](?!canvas['\"])[a-z0-9_-]+['\"]", re.IGNORECASE)),
    ("dom_innerHTML", re.compile(r"\.innerHTML\b|\binsertAdjacentHTML\b")),
]

DOM_HTML_PATTERN = re.compile(r"<\s*(div|button|input|textarea|select|form|p|span|h[1-6]|ul|li|table|img)\b", re.IGNORECASE)

FONT_SIZE_PATTERNS: list[tuple[str, re.Pattern[str]]] = [
    ("font_px", re.compile(r"""\.font\s*=\s*['"][^'"]*?(\d+(?:\.\d+)?)px""")),
    ("fontSize", re.compile(r"\bfontSize\s*[:=]\s*(\d+(?:\.\d+)?)\b")),
    ("minFontSize", re.compile(r"\bminFontSize\s*[:=]\s*(\d+(?:\.\d+)?)\b")),
    ("titleSize", re.compile(r"\btitleSize\s*[:=]\s*(\d+(?:\.\d+)?)\b")),
    ("subSize", re.compile(r"\bsubSize\s*[:=]\s*(\d+(?:\.\d+)?)\b")),
]

SENSITIVE_WORDS = [
    "游戏",
    "点一下屏幕",
    "加微信",
    "关注复活",
    "关注解锁",
    "分享解锁",
    "微信",
    "支付宝",
    "花呗",
    "朋友圈",
    "钉钉",
    "击败全国",
]


def strip_js_comments_preserve_lines(code: str) -> str:
    """Replace // and /* */ comments with spaces while preserving newlines and string literals."""
    out: list[str] = []
    n = len(code)
    i = 0
    while i < n:
        ch = code[i]
        nxt = code[i + 1] if i + 1 < n else ""
        # String literals (single, double, template)
        if ch in ("'", '"', "`"):
            quote = ch
            out.append(ch)
            i += 1
            while i < n:
                c = code[i]
                out.append(c)
                if c == "\\" and i + 1 < n:
                    i += 1
                    out.append(code[i])
                elif c == quote:
                    i += 1
                    break
                i += 1
            continue
        # Line comment
        if ch == "/" and nxt == "/":
            out.append("  ")
            i += 2
            while i < n and code[i] != "\n":
                out.append(" ")
                i += 1
            continue
        # Block comment
        if ch == "/" and nxt == "*":
            out.append("  ")
            i += 2
            while i < n:
                if code[i] == "*" and i + 1 < n and code[i + 1] == "/":
                    out.append("  ")
                    i += 2
                    break
                out.append("\n" if code[i] == "\n" else " ")
                i += 1
            continue
        out.append(ch)
        i += 1
    return "".join(out)


def read_png_size(path: Path) -> tuple[int, int] | None:
    data = path.read_bytes()
    if len(data) < 24 or data[:8] != b"\x89PNG\r\n\x1a\n":
        return None
    w, h = struct.unpack(">II", data[16:24])
    return (w, h)


def read_jpg_size(path: Path) -> tuple[int, int] | None:
    data = path.read_bytes()
    if len(data) < 4 or data[:2] != b"\xff\xd8":
        return None
    i = 2
    while i + 9 < len(data):
        if data[i] != 0xFF:
            i += 1
            continue
        marker = data[i + 1]
        if marker in (0xC0, 0xC1, 0xC2):
            h, w = struct.unpack(">HH", data[i + 5 : i + 9])
            return (w, h)
        if marker in (0xD8, 0xD9) or (0xD0 <= marker <= 0xD7):
            i += 2
            continue
        seg_len = struct.unpack(">H", data[i + 2 : i + 4])[0]
        if seg_len < 2:
            break
        i += 2 + seg_len
    return None


def scan_json_metrics(obj: object, path_prefix: str, violations: list[str]) -> None:
    if isinstance(obj, dict):
        lr = obj.get("limit_reason")
        sf = obj.get("sampled_frames")
        if lr == "sampling_budget" and isinstance(sf, (int, float)) and sf < 120:
            violations.append(
                f"[CHECK_JSON:sampling_budget] {path_prefix}.sampled_frames={sf} (<120, hit sampling_budget early!)"
            )
        dc = obj.get("draw_calls")
        if isinstance(dc, (int, float)) and dc > 800:
            violations.append(f"[CHECK_JSON:draw_calls] {path_prefix}.draw_calls = {dc} (> 800)")
        for k, v in obj.items():
            if isinstance(v, (dict, list)):
                scan_json_metrics(v, f"{path_prefix}.{k}", violations)
    elif isinstance(obj, list):
        for idx, item in enumerate(obj):
            if isinstance(item, (dict, list)):
                scan_json_metrics(item, f"{path_prefix}[{idx}]", violations)


def scan_check_json(check_path: Path, violations: list[str]) -> None:
    if not check_path.exists():
        violations.append(f"[CHECK_JSON] File not found: {check_path}")
        return
    try:
        data = json.loads(check_path.read_text(encoding="utf-8"))
    except Exception as exc:
        violations.append(f"[CHECK_JSON] Invalid JSON in {check_path}: {exc}")
        return

    if data.get("ok") is not True:
        violations.append(f"[CHECK_JSON] ok={data.get('ok')} (must be True)")
    errs = data.get("errors") or []
    if len(errs) > 0:
        violations.append(f"[CHECK_JSON] errors count={len(errs)} (must be 0)")

    for idx, w in enumerate(data.get("warnings") or []):
        code = w.get("code") or w.get("rule") or "" if isinstance(w, dict) else str(w)
        msg = w.get("message") or "" if isinstance(w, dict) else ""
        joined = f"{code} {msg}"
        if "api.ignored" in joined or "api.runtime-filtered" in joined:
            violations.append(f"[CHECK_JSON:warning] warnings[{idx}]: {code} {msg[:100]}")

    scan_json_metrics(data, "root", violations)


def scan_cover(cover_path: Path, cover_cta: str | None, violations: list[str]) -> None:
    if not cover_path.exists():
        violations.append(f"[COVER_REDLINE] Cover not found: {cover_path}")
        return
    size = cover_path.stat().st_size
    if size >= 10 * 1024 * 1024:
        violations.append(f"[COVER_REDLINE] {cover_path.name} size {size} B >= 10 MiB")
    ext = cover_path.suffix.lower()
    dims = read_png_size(cover_path) if ext == ".png" else read_jpg_size(cover_path) if ext in (".jpg", ".jpeg") else None
    if dims is None:
        violations.append(f"[COVER_REDLINE] {cover_path.name}: unreadable image dimensions (use PNG/JPG)")
    elif dims != (1080, 1920):
        violations.append(f"[COVER_REDLINE] {cover_path.name}: {dims[0]}x{dims[1]} != required 1080x1920")

    if cover_cta is not None:
        cta = cover_cta.strip()
        if not (1 <= len(cta) <= 4):
            violations.append(f"[COVER_REDLINE] cover CTA '{cta}' length={len(cta)} (must be 1..4 chars)")
        for word in SENSITIVE_WORDS:
            if word in cta:
                violations.append(f"[COVER_REDLINE] cover CTA '{cta}' contains sensitive word '{word}'")


def scan_project(
    root: Path,
    feed_only: bool,
    zip_path: Path | None,
    cover_path: Path | None = None,
    cover_cta: str | None = None,
    check_json_path: Path | None = None,
    min_font: float = 28.0,
) -> list[str]:
    violations: list[str] = []
    if not root.exists() or not root.is_dir():
        return [f"[PATH] Directory not found: {root}"]

    op_data: dict[str, object] | None = None
    op_path = root / "openplay.json"
    if op_path.exists():
        try:
            op_data = json.loads(op_path.read_text(encoding="utf-8"))
        except Exception as exc:
            violations.append(f"[OPENPLAY] Invalid openplay.json: {exc}")

    native_detail_btn = isinstance(op_data, dict) and op_data.get("customDetailEntryButton") is False

    file_count = 0
    total_code_bytes = 0

    for p in sorted(root.rglob("*")):
        rel_parts = p.relative_to(root).parts
        if any(part in SKIP_DIRS for part in rel_parts):
            continue
        if p.is_dir():
            continue
        file_count += 1
        rel = str(p.relative_to(root))
        ext = p.suffix.lower()
        size = p.stat().st_size
        in_vendor = any(part in VENDOR_LINT_SKIP_DIRS for part in rel_parts)

        if ext in FORBIDDEN_EXTS:
            violations.append(f"[ASSET_REDLINE] {rel}: forbidden extension '{ext}'")
            continue

        if ext == ".png":
            dims = read_png_size(p)
            if dims and (dims[0] > 2048 or dims[1] > 2048):
                violations.append(f"[ASSET_REDLINE] {rel}: PNG {dims[0]}x{dims[1]} exceeds 2048px limit")
        elif ext in (".jpg", ".jpeg"):
            dims = read_jpg_size(p)
            if dims and (dims[0] > 2048 or dims[1] > 2048):
                violations.append(f"[ASSET_REDLINE] {rel}: JPG {dims[0]}x{dims[1]} exceeds 2048px limit")

        if p.name in SKIP_FILES:
            continue

        if ext in (".js", ".json", ".html"):
            if ext in (".js", ".json"):
                total_code_bytes += size
                if size > 16 * 1024 * 1024:
                    violations.append(f"[ASSET_REDLINE] {rel}: {size} B exceeds 16 MiB single file limit")

            if in_vendor:
                continue

            text = p.read_text(encoding="utf-8")
            raw_lines = text.splitlines()

            # Sensitive words across raw UI copy AND comments
            for idx, line in enumerate(raw_lines, 1):
                for word in SENSITIVE_WORDS:
                    if word in line:
                        violations.append(f"[SENSITIVE_WORD] {rel}:{idx} contains '{word}': {line.strip()[:80]}")

            if ext == ".html":
                for idx, line in enumerate(raw_lines, 1):
                    m = DOM_HTML_PATTERN.search(line)
                    if m:
                        violations.append(f"[DOM_LEAK] {rel}:{idx} disallowed HTML tag <{m.group(1)}>")

            if ext == ".js":
                stripped = strip_js_comments_preserve_lines(text)
                code_lines = stripped.splitlines()

                has_pointerdown = bool(re.search(r"['\"]pointerdown['\"]", stripped))
                has_click = bool(re.search(r"addEventListener\s*\(\s*['\"]click['\"]", stripped))
                if has_pointerdown and has_click:
                    violations.append(f"[FORBIDDEN_API] {rel}: mixed pointerdown and click listeners (double-fire risk)")

                has_dy_touch_start = bool(re.search(r"\bdy\.onTouchStart\s*\(", stripped))
                has_enter_detail = bool(re.search(r"\bdy\.enterDetail\s*\(", stripped))
                if has_dy_touch_start and has_pointerdown and has_enter_detail:
                    violations.append(
                        f"[REAL_DEVICE:dual_stack_enterDetail] {rel}: binding dy.onTouchStart + pointerdown with dy.enterDetail() "
                        "risks swallowing trusted UserActivation on real phones (use customDetailEntryButton:false or single-stack pointerup)"
                    )
                if has_dy_touch_start and re.search(r"\.(?:clientX|clientY|pageX|pageY)\b", stripped) and not re.search(r"\.screen[XY]\b", stripped):
                    violations.append(
                        f"[REAL_DEVICE:touch_coords] {rel}: dy.onTouchStart uses clientX/pageX without screenX/screenY fallback (Krypton Touch only guarantees screenX/screenY)"
                    )
                if has_enter_detail and re.search(r"dy\.enterDetail\s*\([^)]*\)\s*\.catch\s*\(\s*\([^)]*\)\s*=>\s*\{\s*\}\s*\)", stripped):
                    violations.append(
                        f"[REAL_DEVICE:silent_catch] {rel}: dy.enterDetail().catch(() => {{}}) silently swallows real-device transition failures"
                    )

                for idx, line in enumerate(code_lines, 1):
                    for rname, pat in FORBIDDEN_API_PATTERNS:
                        if pat.search(line):
                            violations.append(f"[FORBIDDEN_API:{rname}] {rel}:{idx}: {raw_lines[idx - 1].strip()[:90]}")
                    for rname, pat in DOM_JS_PATTERNS:
                        if pat.search(line):
                            violations.append(f"[DOM_LEAK:{rname}] {rel}:{idx}: {raw_lines[idx - 1].strip()[:90]}")
                    for fname, fpat in FONT_SIZE_PATTERNS:
                        for fm in fpat.finditer(line):
                            val = float(fm.group(1))
                            if val < min_font:
                                violations.append(
                                    f"[FONT_REDLINE:{fname}] {rel}:{idx} font size {fm.group(1)} < {min_font:g}: {raw_lines[idx - 1].strip()[:80]}"
                                )
                    if native_detail_btn and re.search(r"\bdy\.enterDetail\s*\(", line):
                        violations.append(
                            f"[REAL_DEVICE:native_btn_conflict] {rel}:{idx} calls dy.enterDetail() while openplay.json sets customDetailEntryButton: false"
                        )
                    if feed_only:
                        if re.search(r"\bdy\.enterDetail\s*\(", line):
                            violations.append(f"[FEED_ONLY] {rel}:{idx} calls dy.enterDetail() in pure feed mode")
                        if re.search(r"\bdy\.setBtnVisibility\s*\(", line):
                            violations.append(f"[FEED_ONLY] {rel}:{idx} calls dy.setBtnVisibility() in pure feed mode")

    if file_count > 10000:
        violations.append(f"[ASSET_REDLINE] file_count={file_count} exceeds 10000")
    if total_code_bytes > 64 * 1024 * 1024:
        violations.append(f"[ASSET_REDLINE] total_code_bytes={total_code_bytes} exceeds 64 MiB")

    if feed_only:
        op_path = root / "openplay.json"
        if not op_path.exists():
            violations.append("[FEED_ONLY] missing openplay.json")
        else:
            op = json.loads(op_path.read_text(encoding="utf-8"))
            if op.get("customDetailEntryButton") is not True:
                violations.append("[FEED_ONLY] openplay.json must set customDetailEntryButton: true")
            if op.get("detailEntry"):
                violations.append(f"[FEED_ONLY] openplay.json must omit detailEntry in pure feed mode (got {op.get('detailEntry')})")

    if zip_path is not None:
        if not zip_path.exists():
            violations.append(f"[ZIP] Missing zip: {zip_path}")
        else:
            zsize = zip_path.stat().st_size
            if zsize >= 50 * 1024 * 1024:
                violations.append(f"[ZIP] {zip_path.name} size {zsize} B >= 50 MiB limit")

    if cover_path is not None:
        scan_cover(cover_path, cover_cta, violations)
    elif cover_cta is not None:
        violations.append("[COVER_REDLINE] --cover-cta specified without --cover")

    if check_json_path is not None:
        scan_check_json(check_json_path, violations)

    return violations


def main() -> int:
    parser = argparse.ArgumentParser(description="DouBridge Preflight Thick Gate v3")
    parser.add_argument("project_dir", type=Path, help="Target project directory (e.g. .../mobile)")
    parser.add_argument("--feed-only", action="store_true", help="Enforce pure Feed (feed_only) contract")
    parser.add_argument("--zip", type=Path, default=None, help="Optional built ZIP path to check < 50 MiB")
    parser.add_argument("--cover", type=Path, default=None, help="Optional cover image path to enforce 1080x1920")
    parser.add_argument("--cover-cta", type=str, default=None, help="Optional cover CTA button text (1..4 chars)")
    parser.add_argument("--check-json", type=Path, default=None, help="Optional CLI check --json output to audit draw_calls & warnings")
    parser.add_argument("--min-font", type=float, default=28.0, help="Min JS font size (default 28 for 1080p Canvas 2D; use 8 for CSS-px DPR-scaled HUDs)")
    args = parser.parse_args()

    violations = scan_project(
        args.project_dir,
        args.feed_only,
        args.zip,
        args.cover,
        args.cover_cta,
        args.check_json,
        args.min_font,
    )
    if violations:
        print(f"[PREFLIGHT FAIL] {args.project_dir} ({len(violations)} violation(s)):")
        for v in violations:
            print("  -", v)
        return 1

    print(f"[PREFLIGHT PASS] {args.project_dir} | feed_only={args.feed_only} | min_font={args.min_font:g} | violations=0")
    return 0


if __name__ == "__main__":
    sys.exit(main())
