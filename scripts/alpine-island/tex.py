import numpy as np, cv2
from scipy.spatial import cKDTree
S=1024;r=np.random.default_rng(3)
fx=np.fft.fftfreq(S)*S;K=np.hypot(*np.meshgrid(fx,fx));K[0,0]=1
def spec(p,lo=1,hi=512,ax=1.):
    k=np.hypot(*np.meshgrid(fx*ax,fx));k[0,0]=1
    f=np.fft.ifft2(np.fft.fft2(r.standard_normal((S,S)))*k**(-p)*(K>=lo)*(K<=hi)).real;return (f/f.std()).astype(np.float32)
def grad(a):return (np.roll(a,-1,1)-np.roll(a,1,1))/2,(np.roll(a,-1,0)-np.roll(a,1,0))/2
yy,xx=np.mgrid[0:S,0:S].astype(np.float32)
def facets(n,warp,asp=1.):
    # chiselled planes: every cell has its own tilt
    p=r.random((n,2))*S;g=r.normal(0,1,(n,2));o=r.normal(0,1,n)
    P=np.concatenate([p+[a*S,b*S] for a in(-1,0,1) for b in(-1,0,1)]);id_=np.tile(np.arange(n),9)
    wx=xx+warp*spec(1.8,2,60);wy=yy+warp*spec(1.8,2,60)
    d,i=cKDTree(P*[1,asp]).query(np.stack([wx.ravel(),wy.ravel()*asp],1),k=2)
    j=i[:,0];cs=S/np.sqrt(n);h=o[id_[j]]*.35+((wx.ravel()-P[j,0])*g[id_[j],0]+(wy.ravel()-P[j,1])*g[id_[j],1])/cs*1.1
    return h.reshape(S,S).astype(np.float32),((d[:,1]-d[:,0])/cs).reshape(S,S).astype(np.float32)
def save(name,h,k,q=90,b=None):
    gx,gy=grad(h);gx*=k;gy*=k;n=1/np.sqrt(1+gx*gx+gy*gy)
    b=h if b is None else b;b=(b-b.mean())/b.std()*.19+.5
    im=np.dstack([-gx*n*.5+.5,-gy*n*.5+.5,b]);cv2.imwrite('../site/assets/'+name,(np.clip(im,0,1)[...,::-1]*255).astype(np.uint8),[cv2.IMWRITE_WEBP_QUALITY,q])
    print(name,np.abs(gx).mean())
a,e1=facets(70,16,1.5);b,e2=facets(420,8,1.4);c,e3=facets(2600,4,1.2)
crack=np.exp(-e1*16)*.8+np.exp(-e2*12)*.3
h=a*1.+b*.42+c*.17-crack*.8+spec(2.0,3)*.30+spec(1.2,40)*.05
strata=np.sin((yy/S*2*np.pi)*14+1.3*spec(2.2,1,20))*.16;h+=strata
save('rock.webp',cv2.GaussianBlur(h,(0,0),.7),7.,88)
g=spec(1.7,3)*.6+spec(.9,30)*.5;_,pe=facets(3500,3);g+=np.clip(pe,0,.5)*1.1
save('ground.webp',g,1.6,86)
w=spec(2.1,4,140,1.0)+.6*spec(1.9,10,200,.6)
save('water.webp',w,4.,88)
