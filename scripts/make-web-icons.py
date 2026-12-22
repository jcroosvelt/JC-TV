#!/usr/bin/env python3
"""Génère les icônes web d'une église (écran d'accueil iPhone/Android, onglet) à partir de son logo. Usage : make-web-icons.py <logo> <dossier_sortie>"""
import sys, os
from PIL import Image, ImageDraw
src, out = sys.argv[1], sys.argv[2]
im = Image.open(src).convert("RGB")
w, h = im.size
s = min(w, h)
top = max(0, int((h - s) * 0.12))      # même cadrage que l'icône Android
im = im.crop(((w - s) // 2, top, (w - s) // 2 + s, top + s))
os.makedirs(out, exist_ok=True)
for name, px in (("icon-192.png", 192), ("icon-512.png", 512), ("favicon.png", 64)):
    im.resize((px, px), Image.LANCZOS).save(os.path.join(out, name), optimize=True)   # iOS applique lui-même ses coins arrondis : carré plein
