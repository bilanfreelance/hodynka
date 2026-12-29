"""Реалістична карта території: з тих самих даних, що зберігає застосунок (лінії, плями, предмети), будуємо 3D-місцевість і знімаємо її в Blender.
python3 scene.py <варіант> <ширина> <проби> <файл.png>   Поруч пише <файл>.json: де на знімку стоїть кожна точка карти.
Моделі й текстури: Poly Haven (CC0)."""
import bpy, sys, json, math, time, random, os
import numpy as np
from mathutils import Vector
from PIL import Image, ImageDraw
from scipy import ndimage as nd

V, RW, SPP, OUT = sys.argv[1], int(sys.argv[2]), int(sys.argv[3]), sys.argv[4]
W = os.environ.get('WORK', '/tmp/w'); T0 = time.time()
D = json.load(open(os.environ.get('DATA') or os.path.join(os.path.dirname(os.path.abspath(__file__)), 'bereznyak.json')))
ITEMS, PINS = D['items'], D['pins']
H = 1.25; rnd = random.Random(7)
wx = lambda p: (p[0], 125 - p[1] * H)

# ---------- геометрія, як у застосунку ----------
def edge(v): return -1 if v <= 2 else 1 if v >= 98 else 0
def bez(p, closed, n=14):
    r = []; m = len(p); rng = range(m) if closed else range(1, m)
    for i in rng:
        b = p[i]; a = p[i-1]; z = p[i-2] if closed or i > 1 else a; c = p[(i+1) % m] if closed or i+1 < m else b
        c1 = [a[k] + (b[k]-z[k])/6 for k in (0, 1)]; c2 = [b[k] - (c[k]-a[k])/6 for k in (0, 1)]
        for j in range(n):
            t = j/n; u = 1-t; r.append([u**3*a[k] + 3*u*u*t*c1[k] + 3*u*t*t*c2[k] + t**3*b[k] for k in (0, 1)])
    if not closed: r.append(list(p[-1]))
    return r
def soft(l): return l if len(l) < 4 else [p if i in (0, len(l)-1) else [(l[i-1][k] + 2*p[k] + l[i+1][k])/4 for k in (0, 1)] for i, p in enumerate(l)]
FAR = 110
def area(pts): return bez([wx((x + edge(x)*FAR, y + edge(y)*FAR)) for x, y in pts], True)
def line(pts):
    p = [wx(q) for q in soft(pts)]; r = bez(p, False)
    for a, b, at in ((pts[0], pts[1], 0), (pts[-1], pts[-2], 1)):
        if edge(a[0]) or edge(a[1]):
            A, B = wx(a), wx(b); d = math.dist(A, B); e = [A[k] + (A[k]-B[k])/d*FAR for k in (0, 1)]; r = [e] + r if at == 0 else r + [e]
    return r
X0, X1, Y0, Y1, PX = -110, 210, -90, 250, 8
SW, SH = (X1-X0)*PX, (Y1-Y0)*PX
ip = lambda q: ((q[0]-X0)*PX, (Y1-q[1])*PX)
def mask(kinds, width=0):
    im = Image.new('L', (SW, SH)); d = ImageDraw.Draw(im)
    for i in ITEMS:
        if i['k'] not in kinds: continue
        if width:
            l = [ip(q) for q in line(i['pts'])]; d.line(l, fill=255, width=int(width*PX), joint='curve')
            for q in l: r = width*PX/2; d.ellipse([q[0]-r, q[1]-r, q[0]+r, q[1]+r], fill=255)
        else: d.polygon([ip(q) for q in area(i['pts'])], fill=255)
    return np.asarray(im, np.float32)/255
g = np.random.default_rng(3)
def noise(size, amp=1.):
    n = g.normal(size=(SH//int(size*PX/2)+4, SW//int(size*PX/2)+4)).astype(np.float32); n = nd.zoom(n, int(size*PX/2)+1, order=3)[:SH, :SW]; return n*amp
wn = [noise(3, .28) + noise(9, .35) for _ in range(2)]
yy, xx = np.mgrid[0:SH, 0:SW].astype(np.float32)
def warp(m, k=1., blur=.12): return nd.map_coordinates(nd.gaussian_filter(m, blur*PX), [yy + wn[0]*PX*k, xx + wn[1]*PX*k], order=1, mode='nearest')
path = warp(mask(['path'], 2.4), .75, .55); road = warp(mask(['road'], 5), .25, .1)
water = warp(mask(['water']), 1.4); river = mask(['river'], 6); water = np.maximum(water, river); wood = warp(mask(['wood']), 2.5, 1.2)
wd = nd.distance_transform_edt(water > .5)/PX; dry = nd.distance_transform_edt(water <= .5)/PX
sand = np.maximum(warp(mask(['sand']), 1.2, .5), np.clip(1.1 - dry/1.1, 0, 1)*.75)
park = Image.new('L', (SW, SH)); pd = ImageDraw.Draw(park)
for i in ITEMS:
    if i['k'] == 'parking':
        c = wx((i['x'], i['y'])); a = ip((c[0]-6, c[1]+4.5)); b = ip((c[0]+6, c[1]-4.5)); pd.rounded_rectangle([*a, *b], 14, fill=255)
        rd = [q for j in ITEMS if j['k'] == 'road' for q in line(j['pts'])]
        if rd: n = min(rd, key=lambda q: math.dist(q, c)); pd.line([ip(c), ip(n)], fill=255, width=4*PX)
road_g = np.maximum(path, warp(np.asarray(park, np.float32)/255, .5, .2))
z = noise(34, .32) + noise(80, .5); z = nd.gaussian_filter(z, 3*PX)
shore = np.clip(dry/9, 0, 1); shore = shore*shore*(3-2*shore)
z = np.where(water > .5, -.25 - np.minimum(wd*.42, 4.5), .14 + np.maximum(0, .55 + z)*shore*1.1)
z = nd.gaussian_filter(z, .35*PX).astype(np.float32) - nd.gaussian_filter(np.maximum(road_g, road), .4*PX)*.12
def at(arr, x, y): i = min(SH-1, max(0, int((Y1-y)*PX))); j = min(SW-1, max(0, int((x-X0)*PX))); return float(arr[i, j])
print('masks', round(time.time()-T0))

# ---------- сцена ----------
bpy.ops.wm.read_factory_settings(use_empty=True)
S = bpy.context.scene; C = S.collection
def load(name):
    with bpy.data.libraries.load(f'{W}/lib_{name}.blend') as (a, b): b.objects = list(a.objects)
    return [o for o in b.objects if o and o.type == 'MESH']
def img(name, arr):
    im = bpy.data.images.new(name, SW, SH, float_buffer=False, is_data=True); a = np.ones((SH, SW, 4), np.float32); a[..., :arr.shape[2]] = np.clip(arr, 0, 1); im.pixels.foreach_set(a[::-1].ravel()); im.pack(); return im
MA, MB = img('ma', np.dstack([road_g, road, sand])), img('mb', np.dstack([nd.gaussian_filter(wood, PX*.8), np.clip(wd/9, 0, 1), np.clip(1-dry/2.2, 0, 1)]))
st = 4; zz = z[::st, ::st]; ny, nx = zz.shape
vx, vy = np.meshgrid(X0 + np.arange(nx)*st/PX, Y1 - np.arange(ny)*st/PX); me = bpy.data.meshes.new('ground')
co = np.dstack([vx, vy, zz]).reshape(-1, 3).astype(np.float32); idx = np.arange(nx*ny).reshape(ny, nx); f = np.dstack([idx[:-1, :-1], idx[1:, :-1], idx[1:, 1:], idx[:-1, 1:]]).reshape(-1, 4)
me.vertices.add(len(co)); me.vertices.foreach_set('co', co.ravel()); me.loops.add(f.size); me.loops.foreach_set('vertex_index', f.ravel().astype(np.int32)); me.polygons.add(len(f)); me.polygons.foreach_set('loop_start', np.arange(0, f.size, 4, dtype=np.int32)); me.update(calc_edges=True); me.shade_smooth()
ground = bpy.data.objects.new('ground', me); C.objects.link(ground)

class N:  # короткий запис вузлів матеріалу
    def __init__(s, m): m.use_nodes = True; s.t = m.node_tree; s.t.nodes.clear(); s.o = s.t.nodes.new('ShaderNodeOutputMaterial'); s.pos = s.t.nodes.new('ShaderNodeNewGeometry').outputs['Position']
    def n(s, k, _out=0, _set={}, **i):
        x = s.t.nodes.new('ShaderNode'+k)
        for a, b in _set.items(): setattr(x, a, b)
        for a, b in i.items():
            q = x.inputs[int(a[1:])] if a[0] == '_' else x.inputs[a.replace('_', ' ')]
            if isinstance(b, bpy.types.NodeSocket): s.t.links.new(b, q)
            else: q.default_value = b
        return x.outputs[_out]
    def mix(s, f, a, b, mode='MIX'):
        x = s.t.nodes.new('ShaderNodeMix'); x.data_type = 'RGBA'; x.blend_type = mode
        for q, v in ((x.inputs[0], f), (x.inputs[6], a), (x.inputs[7], b)):
            if isinstance(v, bpy.types.NodeSocket): s.t.links.new(v, q)
            else: q.default_value = v
        return x.outputs[2]
    def math(s, op, a, b=0., c=False): return s.n('Math', _set={'operation': op, 'use_clamp': c}, _0=a, _1=b)
    def ramp(s, f, *st):
        x = s.t.nodes.new('ShaderNodeValToRGB'); s.t.links.new(f, x.inputs[0]); e = x.color_ramp.elements
        while len(e) < len(st): e.new(.5)
        for q, (p, c) in zip(e, st): q.position = p; q.color = c if len(c) == 4 else (*c, 1)
        return x.outputs[0]
    def noise(s, scale, detail=4, rough=.55): return s.n('TexNoise', Vector=s.pos, Scale=scale, Detail=detail, Roughness=rough)
    def map(s, scale, rot=0, loc=(0, 0, 0)): return s.n('Mapping', Vector=s.pos, Scale=(scale,)*3, Rotation=(0, 0, rot), Location=loc)
    def img(s, im, vec, ext='REPEAT'): return s.n('TexImage', _set={'image': im, 'extension': ext, 'interpolation': 'Cubic'}, Vector=vec)
    def mask(s, im): v = s.n('Mapping', Vector=s.pos, Location=(-X0/(X1-X0), -Y0/(Y1-Y0), 0), Scale=(1/(X1-X0), 1/(Y1-Y0), 1)); x = s.t.nodes.new('ShaderNodeSeparateColor'); s.t.links.new(s.img(im, v, 'EXTEND'), x.inputs[0]); return x.outputs
rgb = lambda h: tuple(((int(h[i:i+2], 16)/255)**2.2) for i in (1, 3, 5)) + (1,)
def tex(rep, name): im = bpy.data.images.load(f'{W}/r-polyhaven-textures-ground-and-terrain{rep}/{name}/2k/{name}_diff_2k.jpg'); return im
winter, autumn, night, dusk, mist = V == 'winter', V == 'autumn', V == 'evening', V == 'sunset', V == 'mist'

m = bpy.data.materials.new('ground'); n = N(m); a, b = n.mask(MA), n.mask(MB)
tg = tex('-3', 'leafy_grass'); g1 = n.img(tg, n.map(.21)); g2 = n.img(tg, n.map(.13, .9, (3, 1, 0))); big = n.noise(.045, 3); mid = n.noise(.35, 5, .65)
gr = n.mix(n.ramp(n.noise(.12, 4), (.42, (0, 0, 0)), (.58, (1, 1, 1))), g1, g2)
lum = n.n('RGBToBW', Color=gr)
lush = n.ramp(lum, (.02, rgb('#1c2b0d')), (.22, rgb('#496f24')), (.5, rgb('#86a848'))); dryg = n.ramp(lum, (.02, rgb('#2f2c12')), (.22, rgb('#7d7a3a')), (.5, rgb('#b9ad69')))
if autumn: lush = n.ramp(lum, (.02, rgb('#2a2a10')), (.22, rgb('#6b6a2b')), (.5, rgb('#a59a55')))
col = n.mix(n.ramp(n.noise(.09, 5, .6), (.38, (.5, .5, .5)), (.66, (0, 0, 0))), n.mix(.35, n.mix(n.ramp(big, (.4, (0, 0, 0)), (.68, (.8, .8, .8))), lush, dryg), gr), rgb('#3d5a22') if not autumn else rgb('#6a5a22')); col = n.mix(.55, col, n.ramp(mid, (.3, (.32, .36, .28)), (.72, (1, 1, 1))), 'MULTIPLY')
fl = n.img(tex('-2', 'forrest_ground_01'), n.map(.2, .4)); fl = n.mix(.6, fl, rgb('#5b5a34'), 'MULTIPLY')
if autumn: lv = n.img(tex('-2', 'forest_leaves_03'), n.map(.25)); fl = n.mix(1, lv, rgb('#e58a3c'), 'MULTIPLY'); fl = n.mix(.5, fl, rgb('#a5541c'))
wf = b[0]; col = n.mix(n.math('MULTIPLY', n.ramp(n.math('ADD', wf, n.math('MULTIPLY', n.math('SUBTRACT', mid, .5), .9)), (.4, (0, 0, 0)), (.62, (1, 1, 1))), .92), col, fl)
if autumn: col = n.mix(n.math('MULTIPLY', n.ramp(n.math('ADD', n.noise(5, 2, .5), n.math('MULTIPLY', big, .25)), (.68, (0, 0, 0)), (.72, (1, 1, 1))), .8), col, n.ramp(n.noise(2.1, 1), (.4, rgb('#b5541a')), (.6, rgb('#d79a2b'))))
sd = n.mix(.55, n.img(tex('', 'aerial_beach_01'), n.map(.09)), rgb('#d9c193')); sd = n.mix(.4, sd, n.ramp(mid, (.3, (.72, .7, .66)), (.7, (1, 1, 1))), 'MULTIPLY')
wet = n.mix(b[2], sd, n.mix(1., sd, (.42, .38, .32, 1), 'MULTIPLY'))
pt = n.mix(.4, n.n('HueSaturation', Saturation=.85, Color=n.img(tex('-2', 'gravel_floor'), n.map(.1))), rgb('#b0956a')); pt = n.mix(.85, pt, n.ramp(n.noise(.8, 8, .72), (.32, (.42, .37, .3)), (.62, (1, 1, 1))), 'MULTIPLY'); pt = n.mix(n.ramp(n.noise(2.6, 6, .7), (.56, (0, 0, 0)), (.66, (.75, .75, .75))), pt, n.mix(.5, col, rgb('#6f6a3a')))
rt = n.mix(.55, n.n('HueSaturation', Saturation=.35, Value=.55, Color=n.img(tex('-2', 'gravel_floor'), n.map(.5))), rgb('#5c5752')); rt = n.mix(.6, rt, n.ramp(n.noise(.7, 8, .7), (.35, (.5, .48, .46)), (.65, (1, 1, 1))), 'MULTIPLY')
jag = n.math('MULTIPLY', n.math('SUBTRACT', n.noise(1.6, 6, .7), .5), .9)
sharp = lambda q, lo=.42, hi=.6, k=1.: n.ramp(n.math('ADD', q, n.math('MULTIPLY', jag, k)), (lo, (0, 0, 0)), (hi, (1, 1, 1)))
sf, pf, rf = sharp(a[2]), n.ramp(n.math('ADD', a[0], n.math('MULTIPLY', n.math('SUBTRACT', n.noise(1.1, 8, .74), .5), 2.1)), (.36, (0, 0, 0)), (.78, (1, 1, 1))), sharp(a[1], .36, .62, .9)
if winter:
    sn = n.mix(n.ramp(mid, (.3, (0, 0, 0)), (.75, (1, 1, 1))), rgb('#dfe6ee'), rgb('#f6f8fa')); col = n.mix(n.ramp(n.math('ADD', n.math('MULTIPLY', lum, .5), n.math('MULTIPLY', mid, .8)), (.34, (.72, .72, .72)), (.52, (1, 1, 1))), col, sn)
    wet = n.mix(.86, wet, sn); pt = n.mix(.72, pt, rgb('#dcd6cc')); rt = n.mix(n.ramp(mid, (.4, (.25, .25, .25)), (.6, (.75, .75, .75))), rt, rgb('#d5d8dc'))
col = n.mix(sf, col, wet); col = n.mix(pf, col, pt); col = n.mix(rf, col, rt)
deep = n.ramp(b[1], (0, rgb('#b9a77c')), (.1, rgb('#8f9a70')), (.3, rgb('#3f6257')), (.75, rgb('#16363a')))
isw = n.ramp(b[1], (0, (0, 0, 0)), (.015, (1, 1, 1))); col = n.mix(isw, col, n.mix(.35, deep, n.mix(1., sd, deep, 'MULTIPLY')))
bmp = n.n('Bump', Strength=.55, Distance=.25, Height=n.n('RGBToBW', Color=col)); bmp = n.n('Bump', Strength=.35, Distance=.6, Height=mid, Normal=bmp)
p = n.n('BsdfPrincipled', Base_Color=col, Roughness=.93, Normal=bmp, **{'Specular_IOR_Level': .2}); n.t.links.new(p, n.o.inputs[0]); me.materials.append(m)

m = bpy.data.materials.new('water'); n = N(m); b = n.mask(MB)
wv = n.n('TexNoise', Vector=n.n('Mapping', Vector=n.pos, Scale=(.55, 1.3, 1), Rotation=(0, 0, .5)), Scale=1.1, Detail=5, Roughness=.6); bmp = n.n('Bump', Strength=.16 if not dusk else .22, Distance=.35, Height=wv)
if winter:
    ice = n.mix(n.ramp(n.noise(.16, 6, .62), (.56, (0, 0, 0)), (.68, (1, 1, 1))), n.mix(n.ramp(n.noise(.22, 5, .55), (.3, (0, 0, 0)), (.75, (1, 1, 1))), rgb('#8aa3ad'), rgb('#c3d3da')), rgb('#eff4f7')); s1 = n.n('BsdfPrincipled', Base_Color=ice, Roughness=.28, Normal=bmp)
else:
    fr = n.n('Fresnel', IOR=1.33, Normal=bmp); s1 = n.n('MixShader', _0=fr, _1=n.n('BsdfTransparent', Color=(.86, .95, .93, 1)), _2=n.n('BsdfAnisotropic', _set={}, Color=(1, 1, 1, 1), Roughness=.05, Normal=bmp))
n.t.links.new(s1, n.o.inputs[0]); wm = bpy.data.meshes.new('water'); wm.from_pydata([(X0, Y0, 0), (X1, Y0, 0), (X1, Y1, 0), (X0, Y1, 0)], [], [(0, 1, 2, 3)]); wm.materials.append(m); wo = bpy.data.objects.new('water', wm); wo.location.z = -.12 if not winter else -.08; C.objects.link(wo)
print('ground', round(time.time()-T0))

# ---------- рослини ----------
def tint(mat, fn):
    t = mat.node_tree; pb = next((x for x in t.nodes if x.type == 'BSDF_PRINCIPLED'), None)
    if not pb: return
    q = pb.inputs['Base Color']; h = N.__new__(N); h.t = t; h.pos = t.nodes.new('ShaderNodeNewGeometry').outputs['Position']; h.info = t.nodes.new('ShaderNodeObjectInfo').outputs['Random']; h.nrm = t.nodes.new('ShaderNodeNewGeometry').outputs['Normal']
    c = fn(h, q.links[0].from_socket if q.is_linked else tuple(q.default_value)); t.links.new(c, q); pb.inputs['Specular IOR Level'].default_value = .2
    if 'Subsurface Weight' in pb.inputs: pb.inputs['Subsurface Weight'].default_value = 0
    return pb
def snow(h, c, lo=.05, hi=.45):
    x = h.t.nodes.new('ShaderNodeSeparateXYZ'); h.t.links.new(h.nrm, x.inputs[0]); up = h.math('ADD', h.math('ABSOLUTE', x.outputs[2]), h.math('MULTIPLY', h.math('SUBTRACT', h.noise(2.2, 3), .5), .8)); return h.mix(h.ramp(up, (lo, (0, 0, 0)), (hi, (.95, .95, .95))), c, rgb('#eef3f8'))
def leaves(h, c):
    if autumn: k = h.n('RGBToBW', Color=c); pal = h.ramp(h.info, (0, rgb('#e0a021')), (.3, rgb('#d9731a')), (.55, rgb('#b8401b')), (.75, rgb('#d8b338')), (1, rgb('#8f9a35'))); return h.mix(1, pal, h.ramp(k, (0, (.25, .25, .25)), (.16, (1.0, 1.0, 1.0))), 'MULTIPLY')
    pal = h.ramp(h.info, (0, (.75, .95, .5)), (.5, (.95, 1, .6)), (1, (.62, .9, .5))); return h.mix(.85, h.n('HueSaturation', Saturation=1.05, Value=3.1, Color=c), pal, 'MULTIPLY')
def needles(h, c):
    if winter: return snow(h, c)
    return h.mix(.6, h.n('HueSaturation', Value=2.4, Saturation=1.0, Color=c), h.ramp(h.info, (0, (.7, .85, .6)), (1, (1, 1, .75))), 'MULTIPLY')
fir = load('fir')[1:] ; isl = load('isl1') + load('isl2') + load('small'); sap = load('firs'); rocks = load('rock'); grass = [o for o in load('grass') if 'large' in o.name or 'mid' in o.name]; shr = load('shrub')
bar = bpy.data.materials.new('none'); bar.use_nodes = True; bar.node_tree.nodes.clear(); _o = bar.node_tree.nodes.new('ShaderNodeOutputMaterial'); bar.node_tree.links.new(bar.node_tree.nodes.new('ShaderNodeBsdfTransparent').outputs[0], _o.inputs[0])
seen = set()
for o in fir + isl + sap + grass + shr + rocks:
    for s in o.data.materials:
        if s.name in seen: continue
        seen.add(s.name); nm = s.name
        if 'leaves' in nm: tint(s, leaves if not winter else snow)
        elif 'twig' in nm: tint(s, needles)
        elif 'grass' in nm: tint(s, lambda h, c: h.mix(.7, c, rgb('#eef3f8')) if winter else h.mix(.8, h.n('HueSaturation', Value=2.1, Saturation=.9, Color=c), rgb('#a8a04a') if autumn else rgb('#8fae46')))
        elif winter: tint(s, snow)
if winter:  # листяні дерева взимку голі: прибираємо грані з листям
    for o in isl:
        k = [i for i, s in enumerate(o.data.materials) if 'leaves' in s.name][0]; mi = np.empty(len(o.data.polygons), np.int32); o.data.polygons.foreach_get('material_index', mi)
        import bmesh; bm = bmesh.new(); bm.from_mesh(o.data); bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.material_index == k], context='FACES'); bm.to_mesh(o.data); bm.free()
def put(src, x, y, s, tilt=.03, dz=0):
    o = bpy.data.objects.new(src.name, src.data); o.location = (x, y, at(z, x, y) + dz); o.scale = (s*rnd.uniform(.92, 1.08), s*rnd.uniform(.92, 1.08), s*rnd.uniform(.92, 1.1)); o.rotation_euler = (rnd.uniform(-tilt, tilt), rnd.uniform(-tilt, tilt), rnd.uniform(0, 6.28)); C.objects.link(o); return o
pw = [(p['n'], *wx((p['x'], p['y']))) for p in PINS]; props = [wx((i['x'], i['y'])) for i in ITEMS if 'x' in i and i['k'] in ('parking', 'gate', 'fire', 'bench', 'play', 'flowers', 'lamp', 'pier')]
way = np.maximum(road_g, road); wdist = nd.distance_transform_edt(way < .4)/PX
def free(x, y, gap): return at(wdist, x, y) > gap and at(dry, x, y) > gap*.8 and at(sand, x, y) < .5
islS = [2.1, 2.5, 2.1]
def leafy(x, y, k=1.): i = rnd.randrange(3); put(isl[i], x, y, islS[i]*k*rnd.uniform(.85, 1.15))
def conif(x, y, k=1.): put(rnd.choice(fir), x, y, k*rnd.uniform(.75, 1.15))
cnt = 0; placed = []
OB = V in ('sunset', 'winter', 'mist', 'evening')
BIG = noise(40, 1.); yv = -30.
while yv < 235:
    xv = -95.
    while xv < 195:
        x, y = xv + rnd.uniform(-2, 2), yv + rnd.uniform(-2, 2); inside = -1 < x < 101 and -1 < y < 126; w = at(wood, x, y) > .5; xv += 4.9
        if inside and not w: continue
        if not inside:
            if x < -22 or x > 122 or y < -8 or y > 138:
                if not OB: continue
            if not w and at(BIG, x, y) < (-.1 if y > 126 else .15): continue
        if not free(x, y, 3.4) or any(math.dist((x, y), q[1:]) < 7.5 for q in pw) or any(math.dist((x, y), q) < 4 for q in props): continue
        (conif if rnd.random() < (.28 if autumn else .62 if y > 100 else .5) else leafy)(x, y); placed.append((x, y)); cnt += 1
    yv += 4.4

for i in ITEMS:
    if 'x' not in i: continue
    x, y = wx((i['x'], i['y'])); k = i['k']; s = i.get('s', 1)
    if k == 'trees':
        for dx, dy, q in ((-4.4, -1, .95), (3.8, -1.6, .85), (0, 2.4, 1.1)): (leafy if rnd.random() < .7 else conif)(x + dx*s, y + dy*s, q)
    if k == 'bush':
        for _ in range(7): put(rnd.choice(sap), x + rnd.uniform(-2, 2), y + rnd.uniform(-1.4, 1.4), rnd.uniform(.16, .28))
    if k == 'rock':
        for dx, dy, q in ((0, 0, 1.1), (2, -1, .7), (-1.8, -.8, .6)): put(rnd.choice(rocks), x + dx, y + dy, q, .2, -.2)
# підлісок і поодинокі кущі
for x, y in placed:
    if rnd.random() < .5:
        a, r = rnd.uniform(0, 6.28), rnd.uniform(2, 3.5); q = (x + r*math.cos(a), y + r*math.sin(a))
        if free(*q, 1.5): put(rnd.choice(sap), *q, rnd.uniform(.15, .45))
for _ in range(60):
    x, y = rnd.uniform(0, 100), rnd.uniform(0, 125)
    if free(x, y, 2) and all(math.dist((x, y), q[1:]) > 6 for q in pw): put(rnd.choice(sap + rocks) if rnd.random() < .8 else rnd.choice(rocks), x, y, rnd.uniform(.12, .28))
for _ in range(16000 if not winter else 5000):
    x, y = rnd.uniform(-12, 112), rnd.uniform(-8, 134)
    if at(way, x, y) < .25 and at(dry, x, y) > .5 and at(sand, x, y) < .35: put(rnd.choice(grass), x, y, rnd.uniform(.9, 1.9), .1)
def mat(name, hexc, rough=.8, emit=None, k=0):
    m = bpy.data.materials.new(name); n = N(m); c = n.mix(.5, rgb(hexc), n.ramp(n.noise(3, 6, .7), (.3, (.45, .45, .45)), (.7, (1, 1, 1))), 'MULTIPLY') if not emit else rgb(hexc)
    if winter and not emit: h = n; h.nrm = n.t.nodes.new('ShaderNodeNewGeometry').outputs['Normal']; c = snow(h, c, .5, .9)
    p = n.n('BsdfPrincipled', Base_Color=c, Roughness=rough) if not emit else n.n('Emission', Color=rgb(emit), Strength=k); n.t.links.new(p, n.o.inputs[0]); return m
WOOD, DARK, STONE = mat('wood', '#9a7650'), mat('dark', '#2b2a2a'), mat('stone', '#8b8780'); GLOW = mat('glow', '#ffffff', emit='#ffd79a', k=60 if night else 6 if dusk else 1.2)
def box(x, y, zc, dx, dy, dz, mt, rot=0):
    v = [(sx*dx/2, sy*dy/2, sz*dz/2) for sx in (-1, 1) for sy in (-1, 1) for sz in (-1, 1)]; q = bpy.data.meshes.new('b'); q.from_pydata(v, [], [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)]); q.materials.append(mt); o = bpy.data.objects.new('b', q); o.location = (x, y, zc); o.rotation_euler.z = rot; C.objects.link(o)
def light(x, y, zc, w, col, r=.25): l = bpy.data.lights.new('l', 'POINT'); l.energy = w; l.color = col; l.shadow_soft_size = r; o = bpy.data.objects.new('l', l); o.location = (x, y, zc); C.objects.link(o)
warm = (1, .62, .28)
for i in ITEMS:
    if 'x' not in i: continue
    x, y = wx((i['x'], i['y'])); k = i['k']; s = i.get('s', 1); g0 = at(z, x, y)
    if k == 'pier':
        r = -math.radians(i.get('r', 0))
        for j in range(30): t = (j-14.5)*.42; box(x + 2.5 - t*math.sin(r)*0 + t*1., y, .42, .37, 2.2, .09, WOOD) if not i.get('r') else box(x - t*math.sin(r), y + t*math.cos(r), .42, 2.2, .37, .09, WOOD, r)
        for j in (-5.5, -1.5, 2.5, 6.5):
            for e in (-1, 1): box(x + 2.5 + j, y + e*1.02, -.2, .2, .2, 2.2, DARK)
    if k == 'lamp': box(x, y, g0 + 1.7, .1, .1, 3.4, DARK); box(x, y, g0 + 3.45, .42, .42, .3, GLOW); (night or dusk) and light(x, y, g0 + 3.1, 900 if night else 60, warm)
    if k == 'fire':
        for j in range(11): a = j*6.283/11; put(rocks[j % 6], x + 1.2*math.cos(a), y + 1.2*math.sin(a), .16, .3)
        for a in (0, 1.05, 2.1): box(x, y, g0 + .2, 1.5, .2, .2, WOOD, a)
        for a in (.6, 2.6, 4.7): box(x + 3*math.cos(a), y + 3*math.sin(a), g0 + .3, .45, 2.3, .42, WOOD, a)
        box(x, y, g0 + .5, .5, .5, .5, mat('flame', '#ffffff', emit='#ff8a2a', k=70 if night else 16)); (night or dusk) and light(x, y, g0 + 1.2, 1500 if night else 200, (1, .42, .12), .5)
    if k == 'bench': box(x, y, g0 + .5, 2., .55, .08, WOOD); box(x, y + .3, g0 + .85, 2., .07, .45, WOOD)
    if k == 'play':
        for e in (-1.8, 1.8): box(x + e, y - .7, g0 + 1.2, .12, .12, 2.5, WOOD); box(x + e, y + .7, g0 + 1.2, .12, .12, 2.5, WOOD)
        box(x, y, g0 + 2.4, 3.8, .14, .14, WOOD); box(x - .7, y, g0 + .6, .6, .25, .06, DARK); box(x + .7, y, g0 + .6, .6, .25, .06, DARK)
    if k == 'flowers' and not winter:
        fm = [mat('fl%d' % j, c) for j, c in enumerate(('#d9548c', '#f2d34a', '#f4f2ee', '#8a63c9'))]
        for _ in range(240): a, r = rnd.uniform(0, 6.28), 2.6*math.sqrt(rnd.random()); q = x + 1.4*r*math.cos(a), y + r*math.sin(a); box(*q, at(z, *q) + .32, .24, .24, .1, rnd.choice(fm), a)
if night:
    for nme, x, y in pw:
        if nme != 'Озеро' and nme != 'Олені': light(x + 2, y - 2.5, at(z, x, y) + 2.6, 520, warm, .4)
if mist:  # ранковий туман: кілька легких шарів над землею й озером
    for j, (h0, al) in enumerate(((.7, .16), (1.7, .13), (3, .11), (4.6, .09), (6.5, .08), (9, .08), (12, .07), (15, .06))):
        m = bpy.data.materials.new('mist%d' % j); n = N(m); w_ = n.mask(MB)[1]; q = n.n('TexNoise', Vector=n.map(1, .3, (j*13, j*7, 0)), Scale=.035, Detail=5, Roughness=.55); al *= .8; al_ = n.math('MULTIPLY', n.ramp(q, (.3, (.0, .0, .0)), (.8, (1, 1, 1))), n.math('ADD', al, n.math('MULTIPLY', w_, .07)))
        n.t.links.new(n.n('MixShader', _0=al_, _1=n.n('BsdfTransparent'), _2=n.n('BsdfDiffuse', Color=(.95, .96, 1, 1))), n.o.inputs[0]); q = bpy.data.meshes.new('mist'); q.from_pydata([(X0, Y0, h0), (X1, Y0, h0), (X1, Y1, h0), (X0, Y1, h0)], [], [(0, 1, 2, 3)]); q.materials.append(m); C.objects.link(bpy.data.objects.new('mist', q))
print('plants', cnt, len(C.objects), round(time.time()-T0))

# ---------- світло ----------
wd_ = bpy.data.worlds.new('w'); S.world = wd_; wd_.use_nodes = True; nt = wd_.node_tree; nt.nodes.clear(); out = nt.nodes.new('ShaderNodeOutputWorld'); bg = nt.nodes.new('ShaderNodeBackground'); nt.links.new(bg.outputs[0], out.inputs[0])
#            висота, азимут сонця, сила сонця, колір, розмір, небо, сила неба
SUN = {'summer': (52, 215, 4.4, (1, .95, .86), .6, (.42, .6, 1), .85), 'autumn': (34, 230, 4.6, (1, .86, .66), .7, (.5, .64, 1), .7), 'sunset': (21, 262, 9, (1, .6, .3), .9, (.62, .58, .85), .8),
       'winter': (27, 225, 4.4, (1, .85, .68), .8, (.55, .7, 1), .6), 'evening': (35, 140, .5, (.55, .68, 1), 1.5, (.1, .22, .7), .6), 'mist': (19, 75, 7, (1, .74, .46), 1.2, (.62, .74, 1), .8)}[V]

if V in ('mist', 'sunset'):
    tc = nt.nodes.new('ShaderNodeTexCoord'); sx = nt.nodes.new('ShaderNodeSeparateXYZ'); cr = nt.nodes.new('ShaderNodeValToRGB'); nt.links.new(tc.outputs['Generated'], sx.inputs[0]); nt.links.new(sx.outputs[2], cr.inputs[0]); nt.links.new(cr.outputs[0], bg.inputs[0]); e = cr.color_ramp.elements; e[0].position = 0; e[0].color = (1, .72, .5, 1); e[1].position = .45; e[1].color = (*SUN[5], 1)
bg.inputs[0].default_value = (*SUN[5], 1); bg.inputs[1].default_value = SUN[6]
l = bpy.data.lights.new('sun', 'SUN'); l.energy = SUN[2]; l.color = SUN[3]; l.angle = math.radians(SUN[4]); o = bpy.data.objects.new('sun', l); C.objects.link(o)
el, az = math.radians(SUN[0]), math.radians(SUN[1]); o.rotation_euler = Vector((-math.cos(el)*math.sin(az), -math.cos(el)*math.cos(az), -math.sin(el))).to_track_quat('-Z', 'Y').to_euler()

# ---------- камера: нахил від вертикалі, фокус, 0 = рівно згори без перспективи ----------
CAM = {'summer': (0, 0), 'autumn': (0, 0), 'winter': (40, 0), 'sunset': (45, 40), 'evening': (33, 45), 'mist': (52, 32)}[V]
cd = bpy.data.cameras.new('c'); cam = bpy.data.objects.new('c', cd); C.objects.link(cam); S.camera = cam; S.render.resolution_x = RW; S.render.resolution_y = int(RW*1.25); cd.clip_end = 2000
tl = math.radians(CAM[0]); dirv = Vector((0, math.sin(tl), -math.cos(tl))); cam.rotation_euler = (tl, 0, 0); mid_ = Vector((50, 62.5, 0))
from bpy_extras.object_utils import world_to_camera_view as w2c
corn = [Vector((x, y, 0)) for x in (0, 100) for y in (0, 125)]
if not CAM[1]: cd.type = 'ORTHO'; cd.ortho_scale = 125 if not CAM[0] else 128; cam.location = mid_ - dirv*300 + Vector((0, 0 if not CAM[0] else 6, 0))
else:
    cd.lens = CAM[1]; cd.sensor_fit = 'VERTICAL'; cd.sensor_height = 30; best = None; up_ = Vector((0, math.cos(tl), math.sin(tl))); tgt = {'sunset': (.0, .9), 'evening': (.0, .93), 'mist': (.0, .86)}[V]
    for d in range(60, 320, 3):
        for sh in range(-60, 70, 3):
            loc = mid_ + Vector((0, sh, 0)) - dirv*d; ys = [.5 + (v_ := c - loc).dot(up_)/v_.dot(dirv)*cd.lens/30 for c in corn[:2]]; e = abs(ys[0] - tgt[0]) + abs(ys[1] - tgt[1]) + (0 if abs((corn[0] - loc).x/(corn[0] - loc).dot(dirv)*cd.lens/24) < .66 else .5)
            if best is None or e < best[0]: best = (e, loc)
    cam.location = best[1]
bpy.context.view_layer.update()
def pr(p): x, y = wx(p); q = w2c(S, cam, Vector((x, y, max(at(z, x, y), 0)))); return [round(q.x*100, 1), round((1-q.y)*100, 1)]
json.dump({'pins': {p['n']: pr((p['x'], p['y'])) for p in PINS}, 'items': [[i['k'], *pr((i['x'], i['y']))] for i in ITEMS if i['k'] in ('parking', 'gate', 'fire', 'bench', 'play')], 'corners': [pr(q) for q in ((0, 0), (100, 0), (0, 100), (100, 100))]}, open(OUT[:-4] + '.json', 'w'), ensure_ascii=False)

R = S.render; R.engine = 'CYCLES'; cy = S.cycles; cy.device = 'CPU'; cy.samples = SPP; cy.use_adaptive_sampling = True; cy.adaptive_threshold = .04; cy.use_denoising = True; cy.denoiser = 'OPENIMAGEDENOISE'
cy.max_bounces = 5; cy.diffuse_bounces = 2; cy.glossy_bounces = 2; cy.transparent_max_bounces = 24; cy.sample_clamp_indirect = 4; cy.caustics_reflective = cy.caustics_refractive = False
S.view_settings.view_transform = 'AgX'; S.view_settings.look = 'AgX - Medium High Contrast'; S.view_settings.exposure = {'evening': 1.0, 'winter': 0.05, 'sunset': .35, 'mist': .15}.get(V, .4)
R.image_settings.file_format = 'PNG'; R.filepath = OUT; bpy.ops.render.render(write_still=True); print('DONE', V, round(time.time()-T0), 's')
