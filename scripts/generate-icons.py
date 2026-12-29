#!/usr/bin/env python3
"""Generates Sketyr PNG, ICO, and SVG desktop icons using Pillow (zero external binaries)."""

from pathlib import Path
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "src-tauri" / "icons"
PUBLIC = ROOT / "public"
SIZE = 512


def render_master() -> Image.Image:
    img = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)

    # Rounded obsidian studio badge
    pad = 24
    draw.rounded_rectangle(
        [pad, pad, SIZE - pad, SIZE - pad],
        radius=104,
        fill=(19, 23, 34, 255),
        outline=(51, 61, 84, 255),
        width=12,
    )

    # Soft cyan symmetry & warm sketch amber glow
    glow = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    gd = ImageDraw.Draw(glow)
    gd.ellipse([48, 48, 300, 300], fill=(56, 189, 248, 44))
    gd.ellipse([220, 220, 468, 468], fill=(245, 158, 11, 38))
    img = Image.alpha_composite(img, glow)
    draw = ImageDraw.Draw(img)

    # Vertical dashed symmetry axis
    cx = SIZE // 2
    for y in range(84, 428, 34):
        draw.rounded_rectangle(
            [cx - 4, y, cx + 4, min(y + 18, 428)],
            radius=4,
            fill=(56, 189, 248, 220),
        )

    # Stylized symmetric sketch diamond / silhouette nib
    # Left half (solid light slate-cyan)
    left_poly = [
        (cx - 10, 128),
        (cx - 120, 256),
        (cx - 48, 376),
        (cx - 10, 396),
    ]
    draw.polygon(left_poly, fill=(230, 237, 243, 245))

    # Right half (outlined blueprint sketch echo in cyan)
    right_poly = [
        (cx + 10, 128),
        (cx + 120, 256),
        (cx + 48, 376),
        (cx + 10, 396),
    ]
    draw.polygon(right_poly, fill=(56, 189, 248, 52), outline=(56, 189, 248, 255), width=10)

    # Center anchor ring in warm amber
    draw.ellipse([cx - 22, 234, cx + 22, 278], fill=(13, 16, 23, 255), outline=(245, 158, 11, 255), width=9)

    return img


SVG_ICON = """<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <rect x="24" y="24" width="464" height="464" rx="104" fill="#131722" stroke="#333d54" stroke-width="12"/>
  <g stroke="#38bdf8" stroke-width="8" stroke-linecap="round" stroke-dasharray="18 16">
    <line x1="256" y1="84" x2="256" y2="428"/>
  </g>
  <polygon points="246,128 136,256 208,376 246,396" fill="#e6edf3"/>
  <polygon points="266,128 376,256 304,376 266,396" fill="#38bdf8" fill-opacity="0.22" stroke="#38bdf8" stroke-width="10" stroke-linejoin="round"/>
  <circle cx="256" cy="256" r="22" fill="#0d1017" stroke="#f59e0b" stroke-width="9"/>
</svg>
"""


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    PUBLIC.mkdir(parents=True, exist_ok=True)

    master = render_master()
    targets = {
        "32x32.png": 32,
        "64x64.png": 64,
        "128x128.png": 128,
        "128x128@2x.png": 256,
        "icon.png": 512,
    }
    for name, px in targets.items():
        resized = master.resize((px, px), Image.Resampling.LANCZOS)
        resized.save(OUT / name, format="PNG")

    master.save(
        OUT / "icon.ico",
        format="ICO",
        sizes=[(16, 16), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)],
    )
    (PUBLIC / "icon.svg").write_text(SVG_ICON, encoding="utf-8")
    print(f"Generated Sketyr icons in {OUT} and {PUBLIC / 'icon.svg'}")


if __name__ == "__main__":
    main()
