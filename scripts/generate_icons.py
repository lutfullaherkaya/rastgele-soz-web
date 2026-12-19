#!/usr/bin/env python3
"""
Generate crisp PWA & iPhone icons for Nur Damlası.

Design: Deep emerald (#1B4D3E) subtle radial vignette background,
antique gold (#D4A857) 8-pointed Seljuk star (Rub el Hizb),
centered glowing ivory/gold open-book and nur spark motif.
All PNGs are RGB (no alpha transparency) as required for iOS apple-touch-icon.
"""

from __future__ import annotations

import math
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
ICONS_DIR = ROOT / "icons"

BG_CENTER = (35, 97, 78)      # #23614E
BG_EDGE = (18, 50, 41)        # #123229
GOLD = (212, 168, 87)         # #D4A857
GOLD_LIGHT = (242, 214, 148)  # #F2D694
GOLD_SOFT = (186, 144, 68)    # #BA9044
IVORY = (249, 244, 233)       # #F9F4E9


def make_radial_bg(size: int) -> Image.Image:
    # Draw small radial gradient and smoothly upscale for speed & silky banding-free smoothness
    g_size = 128
    img = Image.new("RGB", (g_size, g_size))
    px = img.load()
    cx = cy = (g_size - 1) / 2.0
    max_d = math.hypot(cx, cy) * 1.05
    for y in range(g_size):
        for x in range(g_size):
            t = min(1.0, math.hypot(x - cx, y - cy) / max_d)
            t = t ** 1.35
            r = int(BG_CENTER[0] * (1 - t) + BG_EDGE[0] * t)
            g = int(BG_CENTER[1] * (1 - t) + BG_EDGE[1] * t)
            b = int(BG_CENTER[2] * (1 - t) + BG_EDGE[2] * t)
            px[x, y] = (r, g, b)
    return img.resize((size, size), Image.Resampling.BICUBIC)


def square_points(cx: float, cy: float, half: float, angle_deg: float):
    rad = math.radians(angle_deg)
    ca, sa = math.cos(rad), math.sin(rad)
    corners = [(-half, -half), (half, -half), (half, half), (-half, half)]
    return [(cx + x * ca - y * sa, cy + x * sa + y * ca) for x, y in corners]


def render_icon(size: int, maskable: bool = False) -> Image.Image:
    # Render at 2x supersampling for ultra-crisp anti-aliased geometry
    ss = size * 2
    bg = make_radial_bg(ss).convert("RGBA")
    overlay = Image.new("RGBA", (ss, ss), (0, 0, 0, 0))
    draw = ImageDraw.Draw(overlay)

    cx = cy = ss / 2.0
    scale = 0.78 if maskable else 0.90

    # Soft golden halo behind the star
    halo = Image.new("RGBA", (ss, ss), (0, 0, 0, 0))
    hd = ImageDraw.Draw(halo)
    halo_r = ss * 0.27 * scale
    hd.ellipse((cx - halo_r, cy - halo_r, cx + halo_r, cy + halo_r), fill=(212, 168, 87, 52))
    halo = halo.filter(ImageFilter.GaussianBlur(radius=ss * 0.06))
    bg = Image.alpha_composite(bg, halo)

    # Outer subtle circular ring
    ring_r = ss * 0.43 * scale
    draw.ellipse(
        (cx - ring_r, cy - ring_r, cx + ring_r, cy + ring_r),
        outline=(212, 168, 87, 70),
        width=max(2, round(ss * 0.006)),
    )

    # Rub el Hizb (8-pointed Seljuk star: two overlapping rotated squares)
    star_half = ss * 0.275 * scale
    stroke_w = max(3, round(ss * 0.020 * scale))
    sq1 = square_points(cx, cy, star_half, 0)
    sq2 = square_points(cx, cy, star_half, 45)

    draw.polygon(sq1, outline=GOLD + (245,), width=stroke_w)
    draw.polygon(sq2, outline=GOLD + (245,), width=stroke_w)

    # Inner diamond accent line
    inner_half = ss * 0.23 * scale
    inner_w = max(2, round(ss * 0.007 * scale))
    draw.polygon(square_points(cx, cy, inner_half, 0), outline=GOLD_LIGHT + (120,), width=inner_w)
    draw.polygon(square_points(cx, cy, inner_half, 45), outline=GOLD_LIGHT + (120,), width=inner_w)

    # Open book motif centered slightly below middle
    book_cy = cy + ss * 0.045 * scale
    bw = ss * 0.14 * scale
    bh = ss * 0.088 * scale
    dip = ss * 0.022 * scale

    left_page = [
        (cx - ss * 0.006 * scale, book_cy + dip),
        (cx - bw * 0.35, book_cy - dip * 0.4),
        (cx - bw, book_cy - dip * 0.2),
        (cx - bw, book_cy + bh),
        (cx - bw * 0.35, book_cy + bh - dip * 0.35),
        (cx - ss * 0.006 * scale, book_cy + bh + dip * 0.85),
    ]
    right_page = [(2 * cx - x, y) for x, y in left_page]

    # Subtle book cover shadow beneath pages
    pad_x = ss * 0.015 * scale
    pad_y = ss * 0.012 * scale
    left_cover = [
        (cx, book_cy + bh + dip * 1.1 + pad_y * 0.3),
        (cx - bw - pad_x, book_cy + bh + pad_y * 0.45),
        (cx - bw - pad_x, book_cy + bh - pad_y * 0.3),
        (cx, book_cy + bh + dip * 0.5),
    ]
    right_cover = [(2 * cx - x, y) for x, y in left_cover]
    draw.polygon(left_cover, fill=GOLD_SOFT + (220,))
    draw.polygon(right_cover, fill=GOLD_SOFT + (220,))

    draw.polygon(left_page, fill=IVORY + (252,))
    draw.polygon(right_page, fill=IVORY + (238,))

    # Subtle center spine line
    draw.line(
        [(cx, book_cy + dip * 0.8), (cx, book_cy + bh + dip * 0.9)],
        fill=BG_EDGE + (200,),
        width=max(2, round(ss * 0.007 * scale)),
    )

    # Subtle radiating light spark / nur droplet above the open book
    spark_cy = cy - ss * 0.085 * scale
    drop_r = ss * 0.028 * scale
    drop_top = spark_cy - drop_r * 1.85
    # Teardrop polygon (bezier-like smooth curve)
    drop_pts = [(cx, drop_top)]
    for i in range(0, 17):
        ang = -math.pi * 0.1 + (math.pi * 1.2) * (i / 16.0)
        x = cx + math.cos(ang) * drop_r
        y = spark_cy + math.sin(ang) * drop_r
        drop_pts.append((x, y))
    draw.polygon(drop_pts, fill=GOLD_LIGHT + (255,))

    # Subtle 4-way glow rays around nur drop
    ray_len = ss * 0.068 * scale
    ray_gap = ss * 0.044 * scale
    ray_w = max(2, round(ss * 0.0075 * scale))
    for deg in (-90, -52, -128, -22, -158):
        rad = math.radians(deg)
        x0 = cx + math.cos(rad) * ray_gap
        y0 = spark_cy + math.sin(rad) * ray_gap
        x1 = cx + math.cos(rad) * (ray_gap + ray_len * (0.75 if abs(deg + 90) > 40 else 0.95))
        y1 = spark_cy + math.sin(rad) * (ray_gap + ray_len * (0.75 if abs(deg + 90) > 40 else 0.95))
        draw.line([(x0, y0), (x1, y1)], fill=GOLD_LIGHT + (225,), width=ray_w)

    # Small corner accent dots on the outer ring compass points
    dot_r = max(2, round(ss * 0.010 * scale))
    for deg in range(0, 360, 45):
        rad = math.radians(deg)
        dx = cx + math.cos(rad) * ring_r
        dy = cy + math.sin(rad) * ring_r
        draw.ellipse((dx - dot_r, dy - dot_r, dx + dot_r, dy + dot_r), fill=GOLD + (200,))

    composed = Image.alpha_composite(bg, overlay).convert("RGB")
    return composed.resize((size, size), Image.Resampling.LANCZOS)


def write_favicon_svg(path: Path) -> None:
    svg = """<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128">
  <defs>
    <radialGradient id="bg" cx="50%" cy="48%" r="65%">
      <stop offset="0%" stop-color="#23614E"/>
      <stop offset="100%" stop-color="#123229"/>
    </radialGradient>
  </defs>
  <rect width="128" height="128" rx="26" fill="url(#bg)"/>
  <circle cx="64" cy="64" r="50" fill="none" stroke="#D4A857" stroke-opacity="0.35" stroke-width="1.5"/>
  <g fill="none" stroke="#D4A857" stroke-width="3.2" stroke-linejoin="round">
    <rect x="33" y="33" width="62" height="62"/>
    <rect x="33" y="33" width="62" height="62" transform="rotate(45 64 64)"/>
  </g>
  <path d="M64 38 C64 38 71 48 71 53 A7 7 0 1 1 57 53 C57 48 64 38 64 38Z" fill="#F2D694"/>
  <path d="M63 72 L47 68 L47 82 L63 86 Z" fill="#F9F4E9"/>
  <path d="M65 72 L81 68 L81 82 L65 86 Z" fill="#EFE7D5"/>
  <path d="M46 83 L64 88 L82 83" fill="none" stroke="#D4A857" stroke-width="2" stroke-linecap="round"/>
</svg>
"""
    path.write_text(svg, encoding="utf-8")


def main() -> None:
    ICONS_DIR.mkdir(parents=True, exist_ok=True)
    specs = [
        ("icon-512.png", 512, False),
        ("icon-512-maskable.png", 512, True),
        ("icon-192.png", 192, False),
        ("apple-touch-icon.png", 180, False),
    ]
    for fname, sz, maskable in specs:
        img = render_icon(sz, maskable=maskable)
        out = ICONS_DIR / fname
        img.save(out, format="PNG", optimize=True)
        print(f"Wrote {out.name}: {img.size[0]}x{img.size[1]} ({out.stat().st_size / 1024:.1f} KB)")

    svg_path = ICONS_DIR / "favicon.svg"
    write_favicon_svg(svg_path)
    print(f"Wrote {svg_path.name}: ({svg_path.stat().st_size} bytes)")


if __name__ == "__main__":
    main()
