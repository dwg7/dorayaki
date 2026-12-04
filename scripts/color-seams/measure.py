"""E051: the plan's remaining measures. Edge step with sheet offsets plus field, ground-to-raised contrast per 1 km block, share of
sampled points that leave the sRGB gamut, mean lightness shift. Run from /Volumes/dorayaki/data/e051."""
import os, json, math, numpy as np
from lib import *
E='/Volumes/dorayaki/data/e051'
J=json.load(open(f'{E}/color-offsets.json')); F=J['field']
offs=np.load(f'{E}/offsets.npy')
field=np.fromfile(f'{E}/color-field.i8',np.int8).reshape(F['height'],F['width'],3).astype(np.float32)*F['unit']
c=np.load(f'{E}/cells.npz'); cx,cy,sheet,cls,n,s=(c[k] for k in ('cx','cy','sheet','cls','n','s'))
fx=np.clip(cx//2-F['x0'],0,F['width']-1); fy=np.clip(cy//2-F['y0'],0,F['height']-1)
m0=s/n[:,None]; m1=m0+offs[sheet,cls]+field[fy,fx]
# edge steps, as p1.py pairs them
def edges(M,c_):
    k=(cls==c_)&(n>=10); X,Y,S,W,V=cx[k],cy[k],sheet[k],n[k],M[k]
    cid=X*(1<<20)+Y; o=np.argsort(cid,kind='stable'); cid,S,W,V=cid[o],S[o],W[o],V[o]
    I=[];Jx=[]
    for off in (0,1<<20,1):
        lo=np.searchsorted(cid,cid+off,'left'); hi=np.searchsorted(cid,cid+off,'right'); cnt=hi-lo
        i=np.repeat(np.arange(len(cid)),cnt); j=np.arange(cnt.sum())-np.repeat(np.cumsum(cnt)-cnt,cnt)+np.repeat(lo,cnt)
        keep=S[i]!=S[j]
        if off==0: keep&=S[i]<S[j]
        I.append(i[keep]); Jx.append(j[keep])
    I=np.concatenate(I); Jx=np.concatenate(Jx)
    sw=S[I]>S[Jx]; I,Jx=np.where(sw,Jx,I),np.where(sw,I,Jx)
    pk=S[I]*4096+S[Jx]; d=V[I]-V[Jx]; w=np.minimum(W[I],W[Jx])
    o=np.argsort(pk,kind='stable'); pk,d,w=pk[o],d[o],w[o]
    u,st=np.unique(pk,return_index=True); en=np.append(st[1:],len(pk))
    out=[np.linalg.norm(np.median(d[a:b],0)) for a,b in zip(st,en) if b-a>=3 and w[a:b].sum()>=200]
    return [round(float(np.percentile(out,p)),1) for p in (50,95)], len(out)
for c_,name in ((0,'ground'),(2,'raised')):
    print(name,'edge dE median/95th before',edges(m0,c_),'after offsets+field',edges(m1,c_))
# ground-to-raised contrast per 1 km block (20 cells of 50 m)
bk=(cx//20)*(1<<20)+(cy//20); u,inv=np.unique(bk,return_inverse=True)
def block(M,c_):
    k=cls==c_; W=np.bincount(inv[k],n[k],len(u))
    V=np.stack([np.bincount(inv[k],M[k,i]*n[k],len(u)) for i in range(3)],1)/np.maximum(W,1)[:,None]
    return V,W
res={}
for lab_,M in (('before',m0),('after',m1)):
    g,wg=block(M,0); r,wr=block(M,2); res[lab_]=np.linalg.norm(r-g,axis=1)
ok=(wg>=500)&(wr>=500)
b,a=res['before'][ok],res['after'][ok]
ch=np.abs(a-b)/np.maximum(b,1e-6)
print('blocks',int(ok.sum()),'contrast dE median before',round(float(np.median(b)),2),'after',round(float(np.median(a)),2),
      '; per-block change median %.1f %%, 90th %.1f %%'%(np.median(ch)*100,np.percentile(ch,90)*100),'; blocks over 15 %%: %.1f %%'%((ch>0.15).mean()*100))
for c_,name in ((0,'ground'),(1,'mid'),(2,'raised')):
    k=cls==c_; d=(m1[k]-m0[k]); print(name,'mean shift Lab',np.round((d*n[k][:,None]).sum(0)/n[k].sum(),2),'|dL| p95',round(float(np.percentile(np.abs(d[:,0]),95)),1))
