#!/usr/bin/env python3
"""Génère les icônes Android (mipmap) à partir du logo d'une église. Usage : make-icons.py <logo> <res_dir>"""
import sys, os
from PIL import Image
src, res = sys.argv[1], sys.argv[2]
im = Image.open(src).convert("RGB")
w, h = im.size
s = min(w, h)
top = max(0, int((h - s) * 0.12))  # cadrage sur le visage / médaillon
im = im.crop(((w - s) // 2, top, (w - s) // 2 + s, top + s))
from PIL import ImageDraw

def rounded(img, px, ratio=0.22):
    """Coins arrondis (≈ 22 %) avec fond transparent, rendu lissé (4× puis réduction)."""
    big = img.resize((px * 4, px * 4), Image.LANCZOS).convert("RGBA")
    mask = Image.new("L", (px * 4, px * 4), 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, px * 4 - 1, px * 4 - 1), radius=int(px * 4 * ratio), fill=255)
    big.putalpha(mask)
    return big.resize((px, px), Image.LANCZOS)

for d, px in {"mdpi": 48, "hdpi": 72, "xhdpi": 96, "xxhdpi": 144, "xxxhdpi": 192}.items():
    out = os.path.join(res, f"mipmap-{d}")
    os.makedirs(out, exist_ok=True)
    ic = rounded(im, px)
    ic.save(os.path.join(out, "ic_launcher.png"), optimize=True)
    ic.save(os.path.join(out, "ic_launcher_round.png"), optimize=True) if False else None

# Android 8+ : icône adaptative (le lanceur applique lui-même sa forme : arrondie, ronde ou « squircle »).
for d, px in {"mdpi": 108, "hdpi": 162, "xhdpi": 216, "xxhdpi": 324, "xxxhdpi": 432}.items():
    out = os.path.join(res, f"mipmap-{d}")
    im.resize((px, px), Image.LANCZOS).convert("RGB").save(os.path.join(out, "ic_launcher_background.png"), optimize=True)
any26 = os.path.join(res, "mipmap-anydpi-v26")
os.makedirs(any26, exist_ok=True)
open(os.path.join(any26, "ic_launcher.xml"), "w").write(
    '<?xml version="1.0" encoding="utf-8"?>\n<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">\n'
    '    <background android:drawable="@mipmap/ic_launcher_background"/>\n</adaptive-icon>\n')
