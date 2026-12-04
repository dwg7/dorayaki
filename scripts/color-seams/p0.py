"""E051 P0: mean Lab and count per (50 m cell, sheet, height class), every 10th record for color, every 2nd for the ground."""
import os, sys, time, numpy as np
from multiprocessing import Pool
sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
from lib import *
OUT=f'{E}/parts'
def tile(t):
    x,y=t; w=tile_width(y)
    a,ids=load_tile(x,y,every=2)
    cls=classes(above_ground(a,w))
    a,ids,cls=a[::5],ids[::5],cls[::5]
    cx=x*5+np.clip((a['e']/w*5).astype(np.int64),0,4); cy=y*5+np.clip((a['s']/w*5).astype(np.int64),0,4)
    key=((cx*(1<<20)+cy)*SHEETS+ids)*4+cls
    u,inv=np.unique(key,return_inverse=True)
    L=lab(a['r'],a['g'],a['b'])
    n=np.bincount(inv)
    sums=np.stack([np.bincount(inv,weights=L[:,i]) for i in range(3)],1)
    return u,n,sums
def chunk(args):
    k,tiles=args; path=f'{OUT}/{k:04d}.npz'
    if os.path.exists(path): return len(tiles)
    r=[tile(t) for t in tiles]
    np.savez(path+'.tmp.npz',key=np.concatenate([q[0] for q in r]),n=np.concatenate([q[1] for q in r]),s=np.concatenate([q[2] for q in r]))
    os.rename(path+'.tmp.npz',path); return len(tiles)
if __name__=='__main__':
    os.makedirs(OUT,exist_ok=True)
    tiles=sorted(tuple(map(int,d.split('_'))) for d in os.listdir(SHARDS))
    chunks=[(k,tiles[i:i+200]) for k,i in enumerate(range(0,len(tiles),200))]
    t0=time.time(); done=0
    with Pool(3) as p:
        for c in p.imap_unordered(chunk,chunks):
            done+=c; print(f'{done}/{len(tiles)} tiles {time.time()-t0:.0f} s',flush=True)
    print('P0 done',flush=True)
