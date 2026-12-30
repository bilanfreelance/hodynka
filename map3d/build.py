import json, base64, io, os, sys
from PIL import Image
H='/tmp/w/try'
import numpy as np
def split(p,k):
    a=np.asarray(Image.open(p).convert('RGBA')).astype(np.float32); m=json.load(open(f'{H}/{k}/kit.json'))['at']; dark=np.clip(1.25-a[...,:3].max(-1)/12,0,1); f=np.zeros(a.shape[:2],np.float32)
    for n,(x,y,w,h,_,_) in m.items():
        yy,xx=np.mgrid[0:h,0:w]; e=np.minimum(np.minimum(xx,w-1-xx),np.minimum(yy,h-1-yy)); f[y:y+h,x:x+w]=np.clip(e/min(16,h/8),0,1)
    sh=np.zeros_like(a); peak=np.percentile(a[...,3][(dark>.9)&(a[...,3]>60)],90); sh[...,3]=np.clip(a[...,3]*dark/peak,0,1)*255*f; a[...,3]*=1-dark
    if k=='bare': # хвоя й гілки взимку світліші й зеленіші
        g=np.clip((a[...,1]-np.maximum(a[...,0],a[...,2]))/max(1,1)/6,0,1)[...,None]; v=(a[...,:3]/255)**.8*255; a[...,:3]=v*(1-g)*1.12+v*g*np.array([1.2,1.5,1.12])
    im=lambda q: Image.fromarray(q.clip(0,255).astype(np.uint8)); return im(a), im(sh).resize((a.shape[1]//2,a.shape[0]//2),Image.LANCZOS)
for f in ('compose','move'): open(f'{H}/site/{f}.js','w').write(open(f'/home/user/hodynka/src/shared/live/{f}.js').read().replace('export ',''))
for k in ('summer','autumn','bare','winter'):
    d=f'{H}/{k}'
    if not os.path.exists(f'{d}/kit.png'): continue
    m=json.load(open(f'{d}/kit.json')); m['season']=k; tot=0
    def uri(p,q,alpha=False):
        global tot
        im=p if alpha else Image.open(p).convert('RGB'); b=io.BytesIO(); im.save(b,'webp',quality=q,method=6,alpha_quality=70); tot+=len(b.getvalue()); return 'data:image/webp;base64,'+base64.b64encode(b.getvalue()).decode()
    A,B=split(f'{d}/kit.png',k); m['atlas']=uri(A,80,True); m['shade']=uri(B,60,True); a=tot; m['gr']=[uri(f'{d}/ground-{n}.png',72) for n in 'grass floor path road sand'.split()]
    open(f'{H}/site/kit-{k}.js','w').write(f'(window.KITS||={{}}).{k}='+json.dumps(m)); print(k,'atlas',a//1024,'ground',(tot-a)//1024,'KB')
