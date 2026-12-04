"""E051: share of shard points whose corrected color falls outside sRGB and is clipped (sample: every 20th z17 tile, every 20th record)."""
import os, json, numpy as np
from lib import *
E='/Volumes/dorayaki/data/e051'
J=json.load(open(f'{E}/color-offsets.json')); F=J['field']
offs=np.load(f'{E}/offsets.npy')
field=np.fromfile(f'{E}/color-field.i8',np.int8).reshape(F['height'],F['width'],3).astype(np.float32)*F['unit']
tiles=sorted(os.listdir(SHARDS))[::20]
tot=clip=big=0
for t in tiles:
    x,y=map(int,t.split('_')); w=tile_width(y)
    a,ids=load_tile(x,y,every=4)
    cl=classes(above_ground(a,w)); a,ids,cl=np.array(a[::5]),np.array(ids[::5]),np.array(cl[::5])
    fx=np.clip((x*5+np.clip((a['e']/w*5).astype(np.int64),0,4))//2-F['x0'],0,F['width']-1)
    fy=np.clip((y*5+np.clip((a['s']/w*5).astype(np.int64),0,4))//2-F['y0'],0,F['height']-1)
    L=lab(a['r'],a['g'],a['b'])+offs[ids,cl]+field[fy,fx]
    ly=(L[:,0]+16)/116; lx=ly+L[:,1]/500; lz=ly-L[:,2]/200
    inv=lambda v: np.where(v**3>216/24389,v**3,(116*v-16)/(24389/27))
    X=inv(lx)*0.95047; Y=inv(ly); Z=inv(lz)*1.08883
    rgb=np.stack([3.2406*X-1.5372*Y-0.4986*Z,-0.9689*X+1.8758*Y+0.0415*Z,0.0557*X-0.204*Y+1.057*Z],1)
    srgb=np.where(rgb<=0.0031308,12.92*rgb,1.055*np.maximum(rgb,0)**(1/2.4)-0.055)*255
    out=((srgb<-0.5)|(srgb>255.5)).any(1); far=((srgb<-8)|(srgb>263)).any(1)
    tot+=len(a); clip+=int(out.sum()); big+=int(far.sum())
print(f'tiles {len(tiles)}, points {tot}: outside sRGB {clip/tot*100:.2f} %, by more than 8 levels {big/tot*100:.2f} %')
