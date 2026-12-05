"""E051 P1: per-sheet Lab offsets by height class from the colors of neighboring 50 m cells of different sheets (least squares)."""
import os, sys, json, numpy as np
sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
from lib import E, CODES, SHEETS
codes=[l.strip() for l in open(CODES) if l.strip()]
idx=json.load(open(os.environ.get('E051_INDEX','/Volumes/dorayaki/opennagasaki/index.json')))['result']
proj=[c.split('-',1)[1] if '-' in c else idx[c]['path'].split('/')[2] for c in codes]
N=len(codes); assert N<=SHEETS
parts=[np.load(f'{E}/parts/{f}') for f in sorted(os.listdir(f'{E}/parts')) if f.endswith('.npz') and 'tmp' not in f]
key=np.concatenate([p['key'] for p in parts]); n=np.concatenate([p['n'] for p in parts]); s=np.concatenate([p['s'] for p in parts])
cls=key%4; k=key//4; sheet=k%SHEETS; k//=SHEETS; cy=k%(1<<20); cx=k>>20
np.savez(f'{E}/cells.npz',cx=cx,cy=cy,sheet=sheet,cls=cls,n=n,s=s)
def solve(c):
    m=(cls==c)&(n>=10); X,Y,S,W=cx[m],cy[m],sheet[m],n[m]; M=s[m]/W[:,None]
    cid=X*(1<<20)+Y; o=np.argsort(cid); cid,S,W,M=cid[o],S[o],W[o],M[o]
    I=[];J=[]
    for off in (0,1<<20,1):
        lo=np.searchsorted(cid,cid+off,'left'); hi=np.searchsorted(cid,cid+off,'right'); cnt=hi-lo
        i=np.repeat(np.arange(len(cid)),cnt); j=np.arange(cnt.sum())-np.repeat(np.cumsum(cnt)-cnt,cnt)+np.repeat(lo,cnt)
        keep=S[i]!=S[j]
        if off==0: keep&=S[i]<S[j]
        I.append(i[keep]); J.append(j[keep])
    I=np.concatenate(I); J=np.concatenate(J)
    sw=S[I]>S[J]; I,J=np.where(sw,J,I),np.where(sw,I,J)
    pk=S[I]*SHEETS+S[J]; d=M[I]-M[J]; w=np.minimum(W[I],W[J])
    o=np.argsort(pk,kind='stable'); pk,d,w=pk[o],d[o],w[o]
    u,start=np.unique(pk,return_index=True); end=np.append(start[1:],len(pk))
    ei=[];ej=[];ed=[];ew=[]
    for key_,a,b in zip(u,start,end):
        tot=w[a:b].sum()
        if b-a<3 or tot<200: continue
        ei.append(key_//SHEETS); ej.append(key_%SHEETS); ed.append(np.median(d[a:b],0)); ew.append(min(tot,3000))
    ei=np.array(ei);ej=np.array(ej);ed=np.array(ed);ew=np.array(ew,float)
    deg=np.bincount(ei,ew,N)+np.bincount(ej,ew,N); base=0.05*np.median(deg[deg>0])
    lam=np.array([base*(5 if p=='sasebo-si_saza-chou' else 1) for p in proj])
    off=np.zeros((N,3)); wt=ew.copy()
    for it in range(4):
        A=np.zeros((N,N))
        np.add.at(A,(ei,ei),wt); np.add.at(A,(ej,ej),wt); np.add.at(A,(ei,ej),-wt); np.add.at(A,(ej,ei),-wt)
        A[np.diag_indices(N)]+=lam
        rhs=np.zeros((N,3)); np.add.at(rhs,ei,-wt[:,None]*ed); np.add.at(rhs,ej,wt[:,None]*ed)
        off=np.linalg.solve(A,rhs)
        r=np.linalg.norm(ed+off[ei]-off[ej],axis=1); wt=ew*np.minimum(1,4/np.maximum(r,1e-6))
    lim=np.array([25,12,12]); cl=np.clip(off,-lim,lim); clamped=float((np.abs(off)>lim).any(1).mean())
    before=np.linalg.norm(ed,axis=1); after=np.linalg.norm(ed+cl[ei]-cl[ej],axis=1)
    q=lambda x:[round(float(np.percentile(x,p)),1) for p in (50,95)]
    print(f'class {c}: edges {len(ew)}, sheets with edges {int((deg>0).sum())}; edge step dE median/95th before {q(before)} after {q(after)}; sheets clamped {clamped*100:.1f} %; mean offset {np.round(cl[deg>0].mean(0),2)}')
    return cl,deg
g,dg=solve(0); r,dr=solve(2)
g[dg==0]=r[dg==0]; r[dr==0]=g[dr==0]
offs=np.stack([g,(g+r)/2,r],1)   # sheet x class (ground, mid, raised) x Lab
np.save(f'{E}/offsets.npy',offs)
json.dump({codes[i]:{'ground':np.round(offs[i,0],2).tolist(),'raised':np.round(offs[i,2],2).tolist()} for i in range(N)},open(f'{E}/sheet-offsets.json','w'))
big=np.argsort(-np.abs(offs[:,2,0]))[:8]
for i in big: print(codes[i],proj[i],'raised',np.round(offs[i,2],1))
