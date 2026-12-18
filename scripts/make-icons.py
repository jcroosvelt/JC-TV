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
for d, px in {"mdpi": 48, "hdpi": 72, "xhdpi": 96, "xxhdpi": 144, "xxxhdpi": 192}.items():
    out = os.path.join(res, f"mipmap-{d}")
    os.makedirs(out, exist_ok=True)
    im.resize((px, px), Image.LANCZOS).save(os.path.join(out, "ic_launcher.png"), optimize=True)
