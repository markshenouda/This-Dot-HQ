#!/usr/bin/env python3
"""Slice a 2x2 character turnaround sheet into game-ready directional sprites.

The image model reliably returns four full-body views in a 2x2 grid on a
transparent (or flat key) background. This script trims each view, normalises
the feet to a shared canvas, and writes front/back/left/right + a portrait.
"""
from __future__ import annotations

import argparse
import json
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

VIEWS = ("front", "back", "left", "right")
# The model often draws both profiles facing the same way. Use the cleaner
# right-facing view and mirror it for the left-facing sprite.
SIDE_SOURCE = 3  # bottom-right quadrant
CANVAS_W, CANVAS_H = 260, 300
BODY_H = 248


def alpha_bbox(rgba: Image.Image) -> tuple[int, int, int, int]:
    alpha = np.array(rgba.getchannel("A"))
    ys, xs = np.where(alpha > 24)
    if len(xs) == 0:
        raise ValueError("no opaque pixels")
    return int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1


def clean_alpha(rgba: Image.Image) -> Image.Image:
    """Cut the outer sliver of fringing and soften semi-transparent edges."""
    arr = np.array(rgba).astype(np.float32)
    alpha = arr[:, :, 3]
    alpha[alpha < 18] = 0
    # Cut the outermost pixel of neon fringing, then feather gently.
    alpha_img = Image.fromarray(alpha.astype(np.uint8)).filter(ImageFilter.MinFilter(3))
    alpha_img = alpha_img.filter(ImageFilter.GaussianBlur(0.45))
    alpha = np.array(alpha_img).astype(np.float32)

    rgb = arr[:, :, :3]
    edge = (alpha > 0) & (alpha < 205)
    if edge.any():
        lum = rgb.mean(axis=2, keepdims=True)
        rgb[edge] = rgb[edge] * 0.72 + lum[edge] * 0.28
    arr[:, :, :3] = rgb
    arr[:, :, 3] = alpha
    return Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8), "RGBA")


def process_sheet(src: Path, out_dir: Path, key: str) -> dict:
    im = Image.open(src)
    if im.mode != "RGBA":
        im = im.convert("RGBA")
    # Composite magenta-keyed images onto transparency first.
    arr = np.array(im)
    if arr.shape[2] == 4 and arr[:, :, 3].min() < 250:
        pass
    else:
        # flat magenta key
        r, g, b = arr[:, :, 0].astype(int), arr[:, :, 1].astype(int), arr[:, :, 2].astype(int)
        key_mask = (r > 190) & (g < 100) & (b > 190)
        alpha = np.where(key_mask, 0, 255).astype(np.uint8)
        out = np.dstack([arr[:, :, :3], alpha])
        im = Image.fromarray(out, "RGBA")
        im = im.filter(ImageFilter.MinFilter(3)).filter(ImageFilter.MaxFilter(3))

    W, H = im.size
    mx, my = W // 2, H // 2
    quadrants = [
        (0, 0, mx, my),       # front
        (mx, 0, W, my),       # back
        (0, my, mx, H),       # left
        (mx, my, W, H),       # right
    ]
    out_dir.mkdir(parents=True, exist_ok=True)
    meta = {"key": key, "views": {}, "portrait": None}

    for name, box in zip(VIEWS, quadrants):
        source_box = quadrants[SIDE_SOURCE] if name == "left" else box
        cell = im.crop(source_box)
        bbox = alpha_bbox(cell)
        view = cell.crop(bbox)
        view = clean_alpha(view)
        if name == "left":
            view = view.transpose(Image.Transpose.FLIP_LEFT_RIGHT)
        scale = BODY_H / view.height
        view = view.resize((max(1, round(view.width * scale)), BODY_H), Image.LANCZOS)
        canvas = Image.new("RGBA", (CANVAS_W, CANVAS_H), (0, 0, 0, 0))
        x = (CANVAS_W - view.width) // 2
        y = CANVAS_H - 8 - view.height
        canvas.alpha_composite(view, (x, y))
        path = out_dir / f"{name}.png"
        canvas.save(path)
        meta["views"][name] = {
            "file": str(path),
            "width": CANVAS_W,
            "height": CANVAS_H,
            "footY": CANVAS_H - 8,
        }

    # Portrait: head and shoulders from the front view.
    front = im.crop(quadrants[0])
    bbox = alpha_bbox(front)
    front = front.crop(bbox)
    front = clean_alpha(front)
    head_h = int(front.height * 0.34)
    head = front.crop((0, 0, front.width, head_h))
    head_bbox = alpha_bbox(head)
    head = head.crop(head_bbox)
    side = max(head.width, head.height)
    portrait = Image.new("RGBA", (side, side), (0, 0, 0, 0))
    portrait.alpha_composite(head, ((side - head.width) // 2, (side - head.height) // 2))
    portrait = portrait.resize((320, 320), Image.LANCZOS)
    portrait_path = out_dir / "portrait.png"
    portrait.save(portrait_path)
    meta["portrait"] = str(portrait_path)

    (out_dir / "meta.json").write_text(json.dumps(meta, indent=2))
    # review contact sheet
    sheet = Image.new("RGBA", (CANVAS_W * 4, CANVAS_H), (28, 26, 24, 255))
    for i, name in enumerate(VIEWS):
        sheet.alpha_composite(Image.open(out_dir / f"{name}.png"), (i * CANVAS_W, 0))
    sheet.save(out_dir / "contact.png")
    return meta


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("src")
    ap.add_argument("out")
    ap.add_argument("key")
    args = ap.parse_args()
    m = process_sheet(Path(args.src), Path(args.out), args.key)
    print(json.dumps(m, indent=2))
