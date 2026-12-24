#!/usr/bin/env python3
"""Writes src/film_font.blood from a font file: tools/film_font.py PlusJakartaSans.ttf

Plus Jakarta Sans, Copyright 2020 The Plus Jakarta Sans Project Authors, SIL Open Font License 1.1.
Each pixel says how far the glyph's edge is, so one picture serves every text size. Needs Pillow and numpy.
"""
import base64, io, sys
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw, ImageFont

SIZE, PAD, OVER, WIDTH = 40, 5, 4, 1024
CHARS = [chr(c) for c in range(32, 127)] + ["·", "×", "µ"]

def distances(mask):
    """Signed distance to the edge in big pixels, by growing outwards ring by ring."""
    reach = PAD * OVER
    out = np.full(mask.shape, float(reach))
    pad = np.pad(mask, reach)
    h, w = mask.shape
    for dy in range(-reach, reach + 1):
        for dx in range(-reach, reach + 1):
            d = (dx * dx + dy * dy) ** 0.5
            if d >= reach: continue
            near = pad[reach + dy:reach + dy + h, reach + dx:reach + dx + w]
            out = np.where((near != mask) & (out > d), d, out)
    return np.where(mask, out, -out)

atlas, metrics, x, y = Image.new("L", (WIDTH, 512)), [], 0, 0
cell = SIZE + 14 + 2 * PAD
for weight in (600, 800):
    font = ImageFont.truetype(sys.argv[1], SIZE * OVER)
    font.set_variation_by_axes([weight])
    for ch in CHARS:
        step = font.getlength(ch) / OVER
        w = int(step + 0.99) + 2 * PAD + 2
        big = Image.new("1", (w * OVER, cell * OVER))
        ImageDraw.Draw(big).text(((PAD + 1) * OVER, (PAD + SIZE) * OVER), ch, 1, font, anchor="ls")
        d = distances(np.array(big))
        d = d.reshape(cell, OVER, w, OVER).mean(axis=(1, 3)) / OVER
        if x + w > WIDTH: x, y = 0, y + cell
        atlas.paste(Image.fromarray(np.clip(128 + d * 127 / PAD, 0, 255).astype(np.uint8)), (x, y))
        metrics.append(f"{x} {y} {w} {step:.2f}")
        x += w
atlas = atlas.crop((0, 0, WIDTH, y + cell))
png = io.BytesIO()
atlas.save(png, "PNG", optimize=True)
text = base64.b64encode(png.getvalue()).decode()
lines = "\n".join("    " + text[i:i + 160] for i in range(0, len(text), 160))
rows = "\n".join("    " + " ".join(metrics[i:i + 12]) for i in range(0, len(metrics), 12))
out = Path(__file__).resolve().parent.parent / "src/film_font.blood"
out.write_text(f'''namespace fpsbench

// Written by tools/film_font.py. Plus Jakarta Sans, Copyright 2020 The Plus Jakarta Sans Project Authors,
// SIL Open Font License 1.1 (https://openfontlicense.org).

const FONT_SIZE: f32 = {SIZE}.0
const FONT_PAD: f32 = {PAD}.0
const FONT_CELL: u64 = {cell}
/// The characters after the printable ASCII ones.
const FONT_EXTRA: str = "{"".join(CHARS[95:])}"

/// Left, top, width and step of every glyph, first in weight 600 and then in 800.
const FONT_GLYPHS: str = """
{rows}
    """

/// A PNG in base64. 128 is the edge of a glyph, and brighter is inside.
const FONT_ATLAS: str = """
{lines}
    """
''')
print(atlas.size, len(text))
atlas.save("/tmp/film_atlas.png") if len(sys.argv) > 2 else None
