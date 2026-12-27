"""Crta ikonicu aplikacije Kišobran -> icons/*.png. Pokretanje: py tools/make_icons.py"""
from pathlib import Path
from PIL import Image, ImageDraw
OUT = Path(__file__).resolve().parent.parent / "icons"
S = 1024
def art(k):
    im = Image.new("RGB", (S, S)); d = ImageDraw.Draw(im)
    for y in range(S):
        t = y / S; d.line([(0, y), (S, y)], fill=tuple(round(a + (b - a) * t) for a, b in zip((20, 48, 74), (60, 134, 189))))
    P = lambda x, y: (512 + (x - 512) * k, 512 + (y - 512) * k)
    for x, y in ((250, 170), (430, 110), (610, 150), (780, 200)):
        d.line([P(x, y), P(x - 28, y + 86)], fill=(111, 211, 255), width=int(34 * k))
    d.line([P(512, 540), P(512, 800)], fill="white", width=int(40 * k))
    d.arc([*P(372, 710), *P(532, 870)], 0, 180, fill="white", width=int(40 * k))
    m = Image.new('L', (S, S), 0); e = ImageDraw.Draw(m)
    e.pieslice([*P(182, 270), *P(842, 930)], 180, 360, fill=255)
    for i in range(3):
        x = 182 + i * 220; e.ellipse([*P(x, 540), *P(x + 220, 660)], fill=0)
    im.paste((255, 209, 102), (0, 0), m)
    d.line([P(512, 560), P(512, 800)], fill="white", width=int(40 * k))
    return im
OUT.mkdir(exist_ok=True)
for name, size, k in (("icon-192.png", 192, .95), ("icon-512.png", 512, .95), ("apple-touch-icon.png", 180, .9), ("icon-maskable-512.png", 512, .72)):
    art(k).resize((size, size), Image.LANCZOS).save(OUT / name)
