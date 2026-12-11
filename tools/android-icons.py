"""Makes the Android app's launcher icons and splash screens from icon.png (the pie on Texture's dark background)."""
import glob, os
from PIL import Image, ImageDraw

root = os.path.join(os.path.dirname(__file__), '..')
res = os.path.join(root, 'android/app/src/main/res')
logo = Image.open(os.path.join(root, 'icon.png')).convert('RGBA')
bg = (31, 30, 29, 255)  # --side

def pie(size, share):
    s = round(size * share)
    return logo.resize((s, s), Image.LANCZOS)

def save(img, path):
    img.save(path)

dens = {'mdpi': 1, 'hdpi': 1.5, 'xhdpi': 2, 'xxhdpi': 3, 'xxxhdpi': 4}
for name, k in dens.items():
    d = os.path.join(res, 'mipmap-' + name)
    # Adaptive icon foreground: 108dp, with the logo inside the 66dp safe zone.
    size = round(108 * k)
    fg = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    p = pie(size, 0.62); fg.alpha_composite(p, ((size - p.width) // 2, (size - p.height) // 2))
    save(fg, os.path.join(d, 'ic_launcher_foreground.png'))
    # Older Androids: a square and a round icon, 48dp.
    size = round(48 * k)
    for file, shape in (('ic_launcher.png', 'square'), ('ic_launcher_round.png', 'round')):
        img = Image.new('RGBA', (size, size), (0, 0, 0, 0))
        mask = Image.new('L', (size, size), 0)
        draw = ImageDraw.Draw(mask)
        if shape == 'round': draw.ellipse((0, 0, size - 1, size - 1), fill=255)
        else: draw.rounded_rectangle((0, 0, size - 1, size - 1), radius=size // 5, fill=255)
        img.paste(Image.new('RGBA', (size, size), bg), (0, 0), mask)
        p = pie(size, 0.78); img.alpha_composite(p, ((size - p.width) // 2, (size - p.height) // 2))
        save(img, os.path.join(d, file))

for path in glob.glob(os.path.join(res, 'drawable*/splash.png')):
    w, h = Image.open(path).size
    img = Image.new('RGBA', (w, h), bg)
    p = pie(min(w, h), 0.28); img.alpha_composite(p, ((w - p.width) // 2, (h - p.height) // 2))
    save(img.convert('RGB'), path)

with open(os.path.join(res, 'values/ic_launcher_background.xml'), 'w') as f:
    f.write('<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">#1F1E1D</color>\n</resources>\n')
print('Android icons and splash screens written')
