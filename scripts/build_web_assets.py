#!/usr/bin/env python3
"""Rebuild the static runtime art from the generated source images.

Run from the repo root:
    python3 scripts/build_web_assets.py

The source files in art/source are the expensive AI generations. This script
is the repeatable half: WebP conversion, magenta keying, contact shadows,
vignette and dust.
"""
from __future__ import annotations

from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "art" / "source"
OUT = ROOT / "client" / "public" / "assets"


def save_webp(src: Path, dst: Path, quality: int) -> None:
    image = Image.open(src).convert("RGB")
    dst.parent.mkdir(parents=True, exist_ok=True)
    image.save(dst, "WEBP", quality=quality, method=6)
    print(f"{dst.relative_to(ROOT)}  {image.width}x{image.height}  {dst.stat().st_size // 1024} KB")


def key_magenta(src: Path, dst: Path, target_height: int) -> None:
    """Remove the flat magenta background and trim to the object."""
    image = Image.open(src).convert("RGB")
    arr = np.array(image)
    r, g, b = arr[:, :, 0].astype(int), arr[:, :, 1].astype(int), arr[:, :, 2].astype(int)
    key = (r > 175) & (b > 175) & (g < 130)
    alpha = np.where(key, 0, 255).astype(np.uint8)

    # Decontaminate the colored fringe left by the key.
    rgb = arr.astype(np.float32)
    edge = Image.fromarray(alpha).filter(ImageFilter.MinFilter(5)).filter(
        ImageFilter.GaussianBlur(1.2)
    )
    e = np.array(edge)
    band = (alpha > 0) & (e < 220)
    if band.any():
        lum = rgb.mean(axis=2, keepdims=True)
        rgb[band] = rgb[band] * 0.5 + lum[band] * 0.5
    alpha = np.array(Image.fromarray(alpha).filter(ImageFilter.MinFilter(3)))

    rgba = Image.fromarray(np.dstack([np.clip(rgb, 0, 255).astype(np.uint8), alpha]))
    bbox = rgba.getbbox()
    if bbox:
        rgba = rgba.crop(bbox)
    width = max(1, round(rgba.width * target_height / rgba.height))
    rgba = rgba.resize((width, target_height), Image.LANCZOS)
    canvas = Image.new("RGBA", (rgba.width + 8, target_height + 8), (0, 0, 0, 0))
    canvas.alpha_composite(rgba, (4, 4))
    dst.parent.mkdir(parents=True, exist_ok=True)
    canvas.save(dst, "PNG", optimize=True)
    print(f"{dst.relative_to(ROOT)}  {canvas.width}x{canvas.height}  {dst.stat().st_size // 1024} KB")


def build_shadow(dst: Path) -> None:
    width, height = 256, 128
    shadow = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    draw = ImageDraw.Draw(shadow)
    for i in range(40, 0, -1):
        alpha = int(60 * (i / 40) ** 2)
        draw.ellipse(
            [
                (width - height * i / 40) / 2,
                height / 2 - (height / 2) * (i / 40) * 0.55,
                (width + height * i / 40) / 2,
                height / 2 + (height / 2) * (i / 40) * 0.55,
            ],
            fill=(10, 8, 5, alpha),
        )
    shadow = shadow.filter(ImageFilter.GaussianBlur(4))
    shadow.save(dst)
    print(f"{dst.relative_to(ROOT)}  shadow")


def build_vignette(dst: Path, width: int, height: int) -> None:
    yy, xx = np.mgrid[0:height, 0:width]
    dx = (xx - width / 2) / (width / 2)
    dy = (yy - height / 2) / (height / 2)
    distance = np.sqrt(dx * dx * 0.75 + dy * dy)
    alpha = (120 * np.clip((distance - 0.55) / 0.45, 0, 1) ** 1.7).astype(np.int16)
    bottom = yy > height * 0.82
    alpha[bottom] = np.clip(
        alpha[bottom] + ((yy[bottom] - height * 0.82) / (height * 0.18) * 60).astype(np.int16),
        0,
        170,
    )
    rgba = np.zeros((height, width, 4), dtype=np.uint8)
    rgba[:, :, 0] = 8
    rgba[:, :, 1] = 7
    rgba[:, :, 2] = 5
    rgba[:, :, 3] = np.clip(alpha, 0, 255).astype(np.uint8)
    Image.fromarray(rgba).save(dst, optimize=True)
    print(f"{dst.relative_to(ROOT)}  vignette")


def build_dust(dst: Path) -> None:
    size = 24
    dust = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(dust)
    for i in range(12, 0, -1):
        alpha = int(60 * (i / 12) ** 2)
        draw.ellipse([12 - i, 12 - i, 12 + i, 12 + i], fill=(255, 244, 220, alpha))
    dust.filter(ImageFilter.GaussianBlur(2)).save(dst)
    print(f"{dst.relative_to(ROOT)}  dust")


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / "props").mkdir(exist_ok=True)
    (OUT / "effects").mkdir(exist_ok=True)

    save_webp(SRC / "style" / "office-gameplay.png", OUT / "office-gameplay.webp", 92)
    save_webp(SRC / "style" / "keyart.png", OUT / "keyart.webp", 90)
    key_magenta(SRC / "props" / "coffee-cart.png", OUT / "props" / "coffee-cart.png", 320)

    background = Image.open(SRC / "style" / "office-gameplay.png")
    build_shadow(OUT / "effects" / "shadow.png")
    build_vignette(OUT / "effects" / "vignette.png", background.width, background.height)
    build_dust(OUT / "effects" / "dust.png")


if __name__ == "__main__":
    main()
