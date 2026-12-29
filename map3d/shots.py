"""Знімки → webp для застосунку: python3 shots.py <ключ> <тека репозиторію> <префікс знімків>"""
import sys, json, os
from PIL import Image
key, repo, pre = sys.argv[1:4]; d = f'{repo}/src/web/real/{key}'; os.makedirs(d, exist_ok=True); r = {}
for v in 'summer autumn winter sunset evening mist'.split():
    if not os.path.exists(f'{pre}{v}.png'): continue
    im = Image.open(f'{pre}{v}.png').convert('RGB'); im.save(f'{d}/{v}.webp', quality=86, method=6); im.resize((168, 210), Image.LANCZOS).save(f'{d}/{v}-s.webp', quality=62, method=6); r[v] = json.load(open(f'{pre}{v}.json'))['corners']
    print(v, os.path.getsize(f'{d}/{v}.webp')//1024, os.path.getsize(f'{d}/{v}-s.webp')/1024)
p = f'{repo}/src/shared/territory-shots.js'; old = json.loads(open(p).read().split('SHOTS = ', 1)[1].rstrip(';\n')) if os.path.exists(p) else {}
old[key] = r; open(p, 'w').write('// Які картинки місцевості є: відбиток малюнка → вигляд → де на картинці кути поля. Пише map3d/shots.py\nexport const SHOTS = ' + json.dumps(old, separators=(',', ':')) + ';\n')
