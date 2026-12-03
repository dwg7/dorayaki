"""E051 previews: original | P1 sheet offsets | P1+P2 regional field at strength 0.3, 0.5, 0.7; points sampled from the shards."""
import os, sys, math, json, numpy as np
from multiprocessing import Pool
sys.path.insert(0,'/Volumes/dorayaki/data/e051')
from lib import *
from PIL import Image, ImageDraw
E='/Volumes/dorayaki/data/e051'
offs=np.load(f'{E}/offsets.npy')
# ---- P2 field: raised cells, corrected by P1, on 100 m cells
c=np.load(f'{E}/cells.npz'); m=c['cls']==2
cx,cy,sheet,n,s=c['cx'][m],c['cy'][m],c['sheet'][m],c['n'][m],c['s'][m]
tot=s+offs[sheet,2]*n[:,None]
x2,y2=cx//2,cy//2; X0,Y0=x2.min()-100,y2.min()-100; W,H=int(x2.max()-X0)+101,int(y2.max()-Y0)+101
G=np.zeros((H,W)); V=np.zeros((H,W,3))
np.add.at(G,(y2-Y0,x2-X0),n); np.add.at(V,(y2-Y0,x2-X0),tot)
def gauss(a,sig):
    ky=np.fft.fftfreq(2*a.shape[0]); kx=np.fft.rfftfreq(2*a.shape[1])
    K=np.exp(-2*(math.pi*sig)**2*(ky[:,None]**2+kx[None,:]**2))
    return np.fft.irfft2(np.fft.rfft2(a,s=(2*a.shape[0],2*a.shape[1]))*K,s=(2*a.shape[0],2*a.shape[1]))[:a.shape[0],:a.shape[1]]
G=np.minimum(G,np.percentile(G[G>0],90)) if False else G
def smooth(sig):
    g=gauss(G,sig); v=np.stack([gauss(V[...,i],sig) for i in range(3)],2)
    return v/np.maximum(g,1e-3)[...,None], g
a1,g1=smooth(5); a5,g5=smooth(25); del V
FIELD=np.where((g1>0.5)[...,None],a5-a1,0)
LIM=np.array([8,5,5])
def tile(args):
    x,y,per=args; w=tile_width(y)
    a,ids=load_tile(x,y,every=4)
    cl=classes(above_ground(a,w))
    a,ids,cl=np.array(a[::6]),np.array(ids[::6]),np.array(cl[::6])
    L=lab(a['r'],a['g'],a['b'])
    p1=L+offs[ids,cl]
    fx=np.clip((x*5+np.clip((a['e']/w*5).astype(np.int64),0,4))//2-X0,0,W-1); fy=np.clip((y*5+np.clip((a['s']/w*5).astype(np.int64),0,4))//2-Y0,0,H-1)
    f=FIELD[fy,fx]
    pix=np.clip((a['s']/w*per).astype(int),0,per-1)*per+np.clip((a['e']/w*per).astype(int),0,per-1)
    cnt=np.bincount(pix,minlength=per*per).reshape(per,per)
    out=np.zeros((5,per,per,3),np.float32)
    for k,v in enumerate([L,p1]+[p1+np.clip(q*f,-LIM,LIM) for q in (0.3,0.5,0.7)]):
        for i in range(3): out[k,...,i]=np.bincount(pix,weights=v[:,i],minlength=per*per).reshape(per,per)
    return x,y,cnt,out
def rgb(L):
    fy=(L[...,0]+16)/116; fx=fy+L[...,1]/500; fz=fy-L[...,2]/200
    inv=lambda t: np.where(t**3>216/24389,t**3,(116*t-16)/(24389/27))
    X=inv(fx)*0.95047; Y=inv(fy); Z=inv(fz)*1.08883
    c=np.stack([3.2406*X-1.5372*Y-0.4986*Z,-0.9689*X+1.8758*Y+0.0415*Z,0.0557*X-0.204*Y+1.057*Z],-1)
    c=np.clip(c,0,1); c=np.where(c<=0.0031308,12.92*c,1.055*c**(1/2.4)-0.055)
    return np.clip(c*255*1.35,0,255)
def view(name,w_,s_,e_,n_,cell,pool):
    Z=2**17
    tx=lambda l:(l+180)/360*Z
    ty=lambda t:(1-math.log(math.tan(math.radians(t))+1/math.cos(math.radians(t)))/math.pi)/2*Z
    x0,x1,y0,y1=int(tx(w_)),int(tx(e_)),int(ty(n_)),int(ty(s_))
    per=max(1,int(round(tile_width((y0+y1)//2)/cell)))
    Wp,Hp=(x1-x0+1)*per,(y1-y0+1)*per
    acc=np.zeros((5,Hp,Wp,3),np.float32); cnt=np.zeros((Hp,Wp))
    tiles=[(x,y,per) for x in range(x0,x1+1) for y in range(y0,y1+1) if os.path.isdir(f'{SHARDS}/{x}_{y}')]
    for k0 in range(0,len(tiles),20):   # at most 20 tiles queued at a time
        for x,y,c,out in pool.map(tile,tiles[k0:k0+20],1):
            sx=slice((x-x0)*per,(x-x0+1)*per); sy=slice((y-y0)*per,(y-y0+1)*per)
            cnt[sy,sx]+=c; acc[:,sy,sx]+=out
    ok=cnt>0; panels=[]
    labels=['now','P1 sheet offsets','P1+field 0.3','P1+field 0.5','P1+field 0.7']
    for k in range(5):
        img=np.zeros((Hp,Wp,3),np.uint8); img[ok]=rgb(acc[k][ok]/cnt[ok][:,None]).astype(np.uint8)
        im=Image.fromarray(img); d=ImageDraw.Draw(im); d.rectangle([0,0,150,16],fill=(0,0,0)); d.text((4,2),labels[k],fill=(255,255,0)); panels.append(im)
    top=Image.new('RGB',(Wp*3+8,Hp*2+4),(255,255,255))
    for k,im in enumerate(panels): top.paste(im,((k%3)*(Wp+4),(k//3)*(Hp+4)))
    top.save(f'{E}/{name}.png'); pair=Image.new('RGB',(Wp*2+4,Hp),(255,255,255)); pair.paste(panels[0],(0,0)); pair.paste(panels[1],(Wp+4,0)); pair.save(f'{E}/{name}-p1.png')
    print(name,len(tiles),'tiles',Wp,Hp,flush=True)
if __name__=='__main__':
    with Pool(2,maxtasksperchild=50) as p:
        view('inasa',129.832,32.742,129.868,32.772,8,p)
        view('sotome',129.70,32.78,129.86,32.92,40,p)
        view('sasebo',129.66,33.13,129.80,33.25,40,p)
        view('makido',129.955,32.752,130.005,32.786,12,p)
    f=np.abs(FIELD[g1>0.5]); print('field |L| p50/p95',np.round(np.percentile(f[:,0],[50,95]),1))
