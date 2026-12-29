# Пакує знімки для застосунку: src/web/real/kit-<пора>-<відбиток>.json + src/shared/live/kits.js
import json,io,base64,hashlib,glob,os,re
R='/home/user/hodynka/'; src=open('/tmp/w/try/build.py').read().split("s=open(")[0]; exec(src); names={}
for f in glob.glob(R+'src/web/real/kit-*.json'): os.remove(f)
for k in ('summer','autumn','bare','winter'):
    d=f'{H}/{k}'
    if not os.path.exists(f'{d}/kit.png'): continue
    m=json.load(open(f'{d}/kit.json')); m['season']=k
    def uri(im,q): b=io.BytesIO(); im.save(b,'webp',quality=q,method=6,alpha_quality=70); return 'data:image/webp;base64,'+base64.b64encode(b.getvalue()).decode()
    A,B=split(f'{d}/kit.png',k); m['atlas']=uri(A,80); m['shade']=uri(B,60); m['gr']=[uri(Image.open(f'{d}/ground-{n}.png').convert('RGB'),72) for n in 'grass floor path road sand'.split()]
    t=json.dumps(m,separators=(',',':')); names[k]=hashlib.sha256(t.encode()).hexdigest()[:8]; open(f'{R}src/web/real/kit-{k}-{names[k]}.json','w').write(t); print(k,len(t)//1024,'KB')
open(R+'src/shared/live/kits.js','w').write('// Згенеровано map3d/kits.py: відбитки файлів зі знімками\nexport const KITS = '+json.dumps(names)+';\n')
