"""Шматочки для реалістичної карти, яку застосунок складає сам: python3 kit.py <summer|autumn|winter> <тека>
ground-*.png: безшовні ґрунти; kit.png + kit.json: дерева, дахи й речі з мʼякою тінню на прозорому тлі. Матеріали й світло ті самі, що в scene.py."""
import sys, os, json, math
SEASON, KOUT, STEP = sys.argv[1], sys.argv[2], (sys.argv[3] if len(sys.argv) > 3 else 'all'); os.makedirs(KOUT, exist_ok=True); json.dump({'items': [], 'pins': []}, open('/tmp/w/none.json', 'w')); os.environ['DATA'] = '/tmp/w/none.json'; here = os.path.dirname(os.path.abspath(__file__))
BARE = SEASON == 'bare'  # зима без снігу: голі дерева й пожовкла трава
sys.argv = ['scene.py', 'winter' if BARE else SEASON, '512', '32', '/tmp/w/none.png']; src = open(os.path.join(here, 'scene.py')).read(); __file__ = os.path.join(here, 'scene.py')
if BARE:
    for a, b in (("if winter:\n    sn = ", "if False:\n    sn = "), ("if autumn: lush = n.ramp(lum, (.02, rgb('#2a2a10')), (.22, rgb('#6b6a2b')), (.5, rgb('#a59a55')))", "lush = n.ramp(lum, (.02, rgb('#2b2614')), (.22, rgb('#6f6238')), (.5, rgb('#a3946a')))"), ("c, rgb('#eef3f8')) if winter", "c, rgb('#a08e5c')) if winter"), ("def snow(h, c, lo=.05, hi=.45):", "def snow(h, c, lo=.05, hi=.45):\n    return c")): assert src.count(a) == 1, a; src = src.replace(a, b)
exec(src[:src.index("m = bpy.data.materials.new('water')")]); GN = n; tiles = {'grass': col, 'floor': n.mix(.55, fl, sn) if winter and not BARE else fl, 'path': pt, 'road': rt, 'sand': wet if winter and not BARE else sd}
src = src.replace('def snow(h, c, lo=.05, hi=.45)', 'def snow(h, c, lo=-.1, hi=.24)')
exec(src[src.index('# ---------- рослини'):src.index("pw = [(p['n']")]); a_ = src.index('def mat(name, hexc'); exec(src[a_:src.index('warm = (1')])
exec(src[src.index('# ---------- світло'):src.index('# ---------- камера')])
if winter: el = math.radians(50); o.rotation_euler = Vector((-math.cos(el)*math.sin(az), -math.cos(el)*math.cos(az), -math.sin(el))).to_track_quat('-Z', 'Y').to_euler()
for q in list(C.objects):
    if q.type == 'MESH': bpy.data.objects.remove(q)
cd = bpy.data.cameras.new('c'); cam = bpy.data.objects.new('c', cd); C.objects.link(cam); S.camera = cam; cd.type = 'ORTHO'; cd.clip_end = 2000
exec(src[src.index('R = S.render;'):src.index("R.image_settings.file_format")]); R.image_settings.file_format = 'PNG'
def shoot(cx, cy_, w, h, ppu, f, spp): cam.location = (cx, cy_, 200); cd.ortho_scale = max(w, h); R.resolution_x, R.resolution_y = int(w*ppu), int(h*ppu); cy.samples = spp; R.filepath = f; bpy.ops.render.render(write_still=True); print('shot', f, round(time.time()-T0))
def plane(x, y, s, mt, zc=0): q = bpy.data.meshes.new('p'); q.from_pydata([(x-s, y-s, zc), (x+s, y-s, zc), (x+s, y+s, zc), (x-s, y+s, zc)], [], [(0, 1, 2, 3)]); q.materials.append(mt); o = bpy.data.objects.new('p', q); C.objects.link(o); return o
def inst(src_, x, y, s, rot=None, tilt=.03, dz=0): o = bpy.data.objects.new(src_.name, src_.data); o.location = (x, y, dz); o.scale = (s,)*3; o.rotation_euler = (rnd.uniform(-tilt, tilt), rnd.uniform(-tilt, tilt), rnd.uniform(0, 6.28) if rot is None else rot); C.objects.link(o); return o
# ---------- ґрунти: знімаємо з запасом і зшиваємо краї плавним переходом ----------
if STEP in ('all', 'ground'):
    P, M, PX_ = 20., 5., 512/20.
    for k, c in tiles.items():
        for q in list(GN.t.nodes):
            if q.type in ('OUTPUT_MATERIAL',): q.name = 'Out'
        pb = [q for q in GN.t.nodes if q.type == 'BSDF_PRINCIPLED'][0]; GN.t.links.new(c, pb.inputs['Base Color']); new = [plane(50, 50, 40, GN.o.id_data and me.materials[0])]
        if k == 'grass' or k == 'floor':
            for _ in range(700 if k == 'grass' and not winter else 200): new.append(inst(rnd.choice(grass), 50 + rnd.uniform(-14, 14), 50 + rnd.uniform(-14, 14), rnd.uniform(.8, 1.7), tilt=.1))
        shoot(50, 50, P+M, P+M, PX_, f'{KOUT}/_{k}.png', 32)
        im = np.asarray(Image.open(f'{KOUT}/_{k}.png').convert('RGB'), np.float32); m_ = im.shape[0]-512; w = np.linspace(0, 1, m_)[:, None, None]; w = w*w*(3-2*w)
        t = im[:512].copy(); t[:m_] = im[512:512+m_]*(1-w) + im[:m_]*w; w = w.transpose(1, 0, 2); r = t[:, :512].copy(); r[:, :m_] = t[:, 512:512+m_]*(1-w) + t[:, :m_]*w
        Image.fromarray(np.clip(r, 0, 255).astype(np.uint8)).save(f'{KOUT}/ground-{k}.png')
        for q in new: bpy.data.objects.remove(q)
if STEP == 'ground': sys.exit()
# ---------- речі: кожна у своїй клітинці на прозорому тлі, тінь ловить невидима підлога ----------
METAL, ROOF1, ROOF2, DECK, STEELW, FAB, WAT = mat('metal', '#6d7278', .5), mat('roof1', '#6f5140', .85), mat('roof2', '#4a4f55', .8), mat('deck', '#b08d63'), mat('tile', '#e6e0d4', .6), mat('fab', '#f1ece2', .9), mat('wat', '#4fa7b0', .08)
def rbox(px_, py_, r, x, y, zc, dx, dy, dz, mt, tilt=None):  # коробка в осях предмета, що стоїть у (px_, py_) і повернутий на r
    c, s = math.cos(r), math.sin(r); box(px_ + x*c - y*s, py_ + x*s + y*c, zc, dx, dy, dz, mt, r); o = C.objects[-1]
    if tilt: o.rotation_mode = 'XYZ'; from mathutils import Matrix; o.matrix_world = Matrix.Translation(o.location) @ Matrix.Rotation(r, 4, 'Z') @ Matrix.Rotation(tilt[1], 4, tilt[0])
STRIPE = mat('stripe', '#c9826b', .9)
def cabin(x, y, r, w=7.4, d=6., mt=ROOF1):
    for i in range(26): rbox(x, y, r, 0, -d/2 - 1.6 + (i-13)*0 , .25, 0.01, .01, .01, DECK) if 0 else None
    for i in range(18): rbox(x, y, r, -w/2 + .2 + i*w/18, -d/2 - 1.3, .32, w/18 - .05, 2.6, .12, DECK)          # тераса
    rbox(x, y, r, 0, 0, 1.4, w - .9, d - .9, 2.8, WOOD); p = .62; n_ = 9; run = d/2 + .45
    for e in (-1, 1):
        for i in range(n_):
            t = (i + .5)/n_; yy_ = e*run*t; zz_ = 2.9 + (run*(1-t))*math.tan(p); L_ = 0
            while L_ < w: q = min(rnd.uniform(1.0, 1.9), w - L_); rbox(x, y, r, -w/2 + L_ + q/2, yy_, zz_, q - .04, run/n_/math.cos(p)*1.22, .1, mt, ('X', -e*p + e*.07)); L_ += q
    rbox(x, y, r, 0, 0, 2.95 + run*math.tan(p), w + .1, .34, .16, METAL); rbox(x, y, r, w*.26, d*.2, 5.1, .75, .75, 1.6, STONE); rbox(x, y, r, w*.26, d*.2, 5.95, .45, .45, .1, DARK)
    for e in (-1, 1): rbox(x, y, r, e*1.4, -d/2 - 1.6, .75, .75, .75, .5, WOOD)
def gazebo(x, y, r=0):
    for k in range(6):
        a = k*math.pi/3
        for i in range(8):
            t = (i+.6)/8; d_ = 3.1*t; wd = 2*d_*math.tan(math.pi/6); box(x + d_*math.cos(a+r), y + d_*math.sin(a+r), 2.4 + (3.1-d_)*.55, .46, wd, .09, ROOF2, a+r); from mathutils import Matrix; o = C.objects[-1]; o.matrix_world = Matrix.Translation(o.location) @ Matrix.Rotation(a+r, 4, 'Z') @ Matrix.Rotation(.5 - .07, 4, 'Y')
    box(x, y, 4.2, .4, .4, .4, METAL, r)
    for k in range(6): a = k*math.pi/3 + math.pi/6; box(x + 3*math.cos(a+r), y + 3*math.sin(a+r), 1.2, .2, .2, 2.4, WOOD)
def cyl(x, y, zc, rad, h, mt, seg=48, rot=(0, 0, 0)):
    import bmesh; q = bpy.data.meshes.new('c'); bm = bmesh.new(); bmesh.ops.create_cone(bm, cap_ends=True, segments=seg, radius1=rad, radius2=rad, depth=h); bm.to_mesh(q); bm.free(); q.materials.append(mt); o = bpy.data.objects.new('c', q); o.location = (x, y, zc); o.rotation_euler = rot; C.objects.link(o); return o
def tub(x, y, r=0):
    for k in range(28): a = k*2*math.pi/28; box(x + 1.35*math.cos(a), y + 1.35*math.sin(a), .6, .14, .29, 1.2, WOOD, a)
    cyl(x, y, .5, 1.3, 1.0, WAT); cyl(x, y, 1.0, 1.24, .06, WAT)
    for i in range(3): box(x + 1.9 + i*.35, y, .7 - i*.25, .33, 1.0, .1, DECK)
    cyl(x - 1.1, y + 1.7, 1.2, .16, 2.4, METAL)
def sauna(x, y, r=0):
    for k in range(20):
        a = k*math.pi/19; c, s = math.cos(a), math.sin(a); rbox(x, y, r, 1.45*c, 0, 1.45 + 1.45*s, .26, 4.6, .1, WOOD, ('Y', math.pi/2 - a))
    for e in (-1.6, 1.6): o_ = [rbox(x, y, r, 1.5*math.cos(k*math.pi/19), e, 1.45 + 1.5*math.sin(k*math.pi/19), .27, .12, .1, METAL, ('Y', math.pi/2 - k*math.pi/19)) for k in range(20)]
    rbox(x, y, r, 0, -2.9, .15, 2.6, 1.2, .12, DECK); cyl(x, y + 1, 3.3, .17, 1.4, METAL)
def sunbeds(x, y, r=0):
    for i in (-1.5, 0, 1.5): rbox(x, y, r, i, 0, .4, .85, 2.3, .14, FAB); rbox(x, y, r, i, .95, .62, .8, .6, .14, FAB, ('X', .5)); rbox(x, y, r, i, 0, .28, .95, 2.4, .1, WOOD)
    import bmesh
    for a0, a1, m_ in [(k*math.pi/4, (k+1)*math.pi/4, FAB if k % 2 else STRIPE) for k in range(8)]:
        q = bpy.data.meshes.new('u'); X_, Y_ = x + .75, y + 1.0; q.from_pydata([(X_, Y_, 2.75), (X_ + 1.45*math.cos(a0), Y_ + 1.45*math.sin(a0), 2.2), (X_ + 1.45*math.cos(a1), Y_ + 1.45*math.sin(a1), 2.2)], [], [(0, 1, 2)]); q.materials.append(m_); C.objects.link(bpy.data.objects.new('u', q))
def many(f, k): 
    def g(x, y):
        for _ in range(k): f(x, y)
    return g
def flowers(x, y):
    fm = [mat('fl%d' % j, c) for j, c in enumerate(('#d9548c', '#f2d34a', '#f4f2ee', '#8a63c9'))]
    for _ in range(26): a, r = rnd.uniform(0, 6.28), 2.6*math.sqrt(rnd.random()); inst(rnd.choice(grass), x + 1.3*r*math.cos(a), y + r*math.sin(a), 1.2)
    if winter: return
    for _ in range(260): a, r = rnd.uniform(0, 6.28), 2.5*math.sqrt(rnd.random()); box(x + 1.35*r*math.cos(a), y + r*math.sin(a), .34, .2, .2, .08, rnd.choice(fm), a)
def fire(x, y):
    for j in range(11): a = j*6.283/11; inst(rocks[j % 6], x + 1.2*math.cos(a), y + 1.2*math.sin(a), .16, tilt=.3)
    for a in (0, 1.05, 2.1): box(x, y, .2, 1.5, .2, .2, DARK if winter else WOOD, a)
    for a in (.6, 2.6, 4.7): box(x + 3*math.cos(a), y + 3*math.sin(a), .3, .45, 2.3, .42, WOOD, a)
    if not winter: box(x, y, .45, .5, .5, .5, mat('flame', '#ffffff', emit='#ff8a2a', k=14))
def play(x, y):
    for e in (-1.8, 1.8): box(x + e, y - .7, 1.2, .14, .14, 2.5, WOOD); box(x + e, y + .7, 1.2, .14, .14, 2.5, WOOD)
    box(x, y, 2.4, 3.8, .18, .18, WOOD); [box(x + e, y, .6, .7, .3, .06, DARK) for e in (-.7, .7)]
def pier(x, y):
    for j in range(24): box(x - 5.1 + j*.42, y, .42, .37, 2.2, .09, WOOD)
def bush(x, y):
    for _ in range(7): inst(rnd.choice(sap), x + rnd.uniform(-2, 2), y + rnd.uniform(-1.4, 1.4), rnd.uniform(.16, .28))
def rock(x, y):
    for dx, dy, q in ((0, 0, 1.1), (2, -1, .7), (-1.8, -.8, .6)): inst(rnd.choice(rocks), x + dx, y + dy, q, tilt=.2, dz=-.2)
def tuft(x, y):
    for _ in range(9): inst(rnd.choice(grass), x + rnd.gauss(0, .9), y + rnd.gauss(0, .9), rnd.uniform(1.2, 2.2), tilt=.15)
def reed(x, y):
    for _ in range(26): o = inst(rnd.choice(grass), x + rnd.gauss(0, 1.1), y + rnd.gauss(0, 1.1), rnd.uniform(2.2, 3.4), tilt=.18); o.scale.z *= 2.2
islS = [2.1, 2.5, 2.1]; PPU = 14
L = [(f'leaf{i}', 27, 27, (lambda i: lambda x, y: inst(isl[i % 3], x, y, islS[i % 3]*(.82 + .09*(i % 5))))(i)) for i in range(7)] + [(f'fir{i}', 21, 21, (lambda i: lambda x, y: inst(fir[i % len(fir)], x, y, .78 + .08*i))(i)) for i in range(6)]
L += [(f'cabin{int(d)}', 21, 19, (lambda d: lambda x, y: cabin(x, y, math.radians(d), mt=ROOF1 if d < 60 else ROOF2))(d)) for d in (0, 35, 90, 145)] + [('gazebo', 14, 14, gazebo), ('sauna', 12, 12, sauna), ('sunbeds', 9, 8, sunbeds), ('tub', 9, 9, tub), ('pier', 13, 6, pier), ('play', 9, 8, play), ('fire', 9, 9, fire), ('flowers', 9, 7, flowers), ('bench', 5, 4, lambda x, y: (box(x, y, .5, 2., .55, .08, WOOD), box(x, y + .3, .85, 2., .07, .45, WOOD))), ('lamp', 8, 8, lambda x, y: (box(x, y, 1.7, .1, .1, 3.4, DARK), box(x, y, 3.45, .42, .42, .3, FAB))), ('bush', 9, 7, bush), ('rock', 9, 7, rock)]
L += [(f'sap{i}', 7, 7, (lambda i: lambda x, y: inst(sap[i % len(sap)], x, y, .22 + .07*i))(i)) for i in range(4)] + [(f'tuft{i}', 7, 7, tuft) for i in range(3)] + [(f'reed{i}', 8, 8, reed) for i in range(3)] + [(f'stone{i}', 4, 4, (lambda i: lambda x, y: inst(rocks[i], x, y, .3 + .12*i, tilt=.3))(i)) for i in range(4)]
WU = 146.; x = y = 0.; row = 0.; meta = {}; sd_ = (math.sin(az), math.cos(az)); 
for nm, w, h, f in L:
    if x + w > WU: x = 0; y += row; row = 0
    # тінь іде геть від сонця: предмет зсуваємо до сонця, щоб уся тінь лишилася в клітинці
    k = .24 if w > 12 else .12; ox, oy = w/2 + sd_[0]*w*k, h/2 + sd_[1]*h*k
    if not STEP.startswith('only:') or nm in STEP[5:].split(','): f(x + ox, -(y + h - oy))
    meta[nm] = [round(v*PPU) for v in (x, y, w, h, ox, h - oy)]; x += w; row = max(row, h)
HU = y + row; g_ = plane(WU/2, -HU/2, 200, bar); g_.is_shadow_catcher = True; g_.data.materials[0] = mat('cat', '#7d8a55'); R.film_transparent = True
if STEP.startswith('only:'):  # перезняти окремі речі й покласти на ті самі місця
    big = Image.open(f'{KOUT}/kit.png')
    for nm in STEP[5:].split(','): X_, Y_, w_, h_ = [v/PPU for v in meta[nm][:4]]; shoot(X_ + w_/2, -(Y_ + h_/2), w_, h_, PPU, f'{KOUT}/_{nm}.png', 48); big.paste(Image.open(f'{KOUT}/_{nm}.png'), tuple(meta[nm][:2]))
    big.save(f'{KOUT}/kit.png'); sys.exit()
json.dump({'ppu': PPU, 'sun': [sd_[0], sd_[1]], 'at': meta}, open(f'{KOUT}/kit.json', 'w')); shoot(WU/2, -HU/2, WU, HU, PPU, f'{KOUT}/kit.png', 40)
