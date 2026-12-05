"""E051: write the tables the builder reads (DORAYAKI_COLOR_OFFSETS): the sheet offsets of p1.py and the regional field at the chosen
strength, clamped, as signed bytes of 0.1 Lab units. Run after p0.py and p1.py: python3 export.py [strength, default 0.5]."""
import os, sys, json, math, numpy as np
E=os.environ.get('E051_DIR','/Volumes/dorayaki/data/e051')
strength=float(sys.argv[1]) if len(sys.argv)>1 else 0.5
offs=np.load(f'{E}/offsets.npy')
c=np.load(f'{E}/cells.npz'); m=c['cls']==2
cx,cy,sheet,n,s=c['cx'][m],c['cy'][m],c['sheet'][m],c['n'][m],c['s'][m]
tot=s+offs[sheet,2]*n[:,None]
x2,y2=cx//2,cy//2; X0,Y0=int(x2.min())-100,int(y2.min())-100; W,H=int(x2.max())-X0+101,int(y2.max())-Y0+101
G=np.zeros((H,W)); V=np.zeros((H,W,3))
np.add.at(G,(y2-Y0,x2-X0),n); np.add.at(V,(y2-Y0,x2-X0),tot)
def gauss(a,sig):
    shape=(2*a.shape[0],2*a.shape[1])
    ky=np.fft.fftfreq(shape[0]); kx=np.fft.rfftfreq(shape[1])
    K=np.exp(-2*(math.pi*sig)**2*(ky[:,None]**2+kx[None,:]**2))
    return np.fft.irfft2(np.fft.rfft2(a,s=shape)*K,s=shape)[:a.shape[0],:a.shape[1]]
def smooth(sig):
    g=gauss(G,sig); return np.stack([gauss(V[...,i],sig) for i in range(3)],2)/np.maximum(g,1e-3)[...,None], g
a1,_=smooth(5); a5,g5=smooth(25); _,g1=smooth(5)
field=np.where((g1>0.5)[...,None],a5-a1,0)
lim=np.array([8,5,5])
q=np.clip(np.round(np.clip(strength*field,-lim,lim)*10),-127,127).astype(np.int8)
q.tofile(f'{E}/color-field.i8')
json.dump({'version':1,'field':{'x0':X0,'y0':Y0,'width':W,'height':H,'unit':0.1,'file':'color-field.i8'},
  'sheets':[np.round(offs[i].reshape(9),2).tolist() for i in range(len(offs))]},open(f'{E}/color-offsets.json','w'),separators=(',',':'))
print('field',W,'x',H,'strength',strength,'|dL| p95',round(float(np.percentile(np.abs(q[g1>0.5][:,0]),95))/10,1))
