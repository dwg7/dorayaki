"""E051 shared pieces: reading a z17 tile's shards, local ground, CIELAB."""
import os, math, numpy as np
from numpy.lib.stride_tricks import sliding_window_view
# Where to read and write: the defaults are the first run (2026-12-04, nagasaki-d27); a later stage sets the three variables.
E=os.environ.get('E051_DIR','/Volumes/dorayaki/data/e051')
SHARDS=os.environ.get('E051_SHARDS','/Volumes/dorayaki/data/tiled-work/nagasaki-d27/shards')
CODES=os.environ.get('E051_CODES','/Volumes/dorayaki/data/d27/nagasaki-s4.codes')
SHEETS=8192   # sheet indices in the cell keys: a codes list may hold up to this many
DT=np.dtype([('e','<f4'),('s','<f4'),('u','<f4'),('r','u1'),('g','u1'),('b','u1'),('k','u1'),('z','<u2')])
if DT.itemsize!=16:
    DT=np.dtype([('e','<f4'),('s','<f4'),('u','<f4'),('r','u1'),('g','u1'),('b','u1'),('k','u1')])
assert DT.itemsize==16
def tile_width(y):
    n=2**17; lat=math.atan(math.sinh(math.pi*(1-2*(y+0.5)/n)))
    return 40075016.686*math.cos(lat)/n
LIN=np.array([c/255/12.92 if c/255<=0.04045 else ((c/255+0.055)/1.055)**2.4 for c in range(256)],np.float32)
def lab(r,g,b):
    R,G,B=LIN[r],LIN[g],LIN[b]
    x=(0.4124*R+0.3576*G+0.1805*B)/0.95047; y=0.2126*R+0.7152*G+0.0722*B; z=(0.0193*R+0.1192*G+0.9505*B)/1.08883
    f=lambda t: np.where(t>216/24389,np.cbrt(t),(24389/27*t+16)/116)
    fx,fy,fz=f(x),f(y),f(z)
    return np.stack([116*fy-16,500*(fx-fy),200*(fy-fz)],1)
def load_tile(x,y,every=1):
    d=f'{SHARDS}/{x}_{y}'; recs=[]; ids=[]
    for f in os.listdir(d):
        if f.endswith('.bin'):
            a=np.fromfile(f'{d}/{f}',dtype=DT)
            if every>1: a=np.array(a[::every])
            recs.append(a); ids.append(np.full(len(a),int(f[:-4]),np.int32))
    # a tile folder may hold no record (every point of it left out at scatter)
    if not recs: return np.empty(0,DT), np.empty(0,np.int32)
    return np.concatenate(recs), np.concatenate(ids)
def above_ground(a,w):
    n=int(w)+2
    cx=np.clip(a['e'].astype(np.int32),0,n-1); cy=np.clip(a['s'].astype(np.int32),0,n-1)
    g=np.full(n*n,np.inf,np.float32); np.minimum.at(g,cy*n+cx,a['u']); g=g.reshape(n,n)
    for ax in (0,1):
        pad=[(15,15) if i==ax else (0,0) for i in (0,1)]
        g=sliding_window_view(np.pad(g,pad,constant_values=np.inf),31,axis=ax).min(-1)
    return a['u']-g[cy,cx]
def classes(h): return np.where(h<0.5,0,np.where(h>2,2,1)).astype(np.int8)
