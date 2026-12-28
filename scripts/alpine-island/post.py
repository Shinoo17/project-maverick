import numpy as np, cv2, heapq, json, zlib, struct
from shade import shade
N=2048; HALF=12288.; C=12.
rd=lambda f:np.fromfile(f,np.float32).reshape(N,N).copy()
h=rd('raw_h.f32');A=rd('raw_a.f32');S=rd('raw_s.f32');LD=rd('raw_l.f32')
land=(S>0)&(h>0.02)
ax=np.arange(N,dtype=np.float32)*C-HALF
X,Z=np.meshgrid(ax,ax)
ss=lambda a,b,x:(lambda t:t*t*(3-2*t))(np.clip((x-a)/(b-a),0,1))
G=lambda a,s:cv2.GaussianBlur(a,(0,0),s)
rng=np.random.default_rng(7)
def noise(scale,seed,o=4):
    r=np.random.default_rng(seed);out=np.zeros((N,N),np.float32);a=1;tot=0
    for i in range(o):
        n=max(2,int(2*HALF/scale*2**i));g=r.standard_normal((n+3,n+3)).astype(np.float32)
        out+=a*cv2.resize(g,(N,N),interpolation=cv2.INTER_CUBIC);tot+=a*a;a*=.5
    return out/np.sqrt(tot)
RWX,RWZ,RWA,RWH=2300,5250,-.14,58.;DX,DZ,DH,DR=-2100,2650,640.,450.;LH=330.
c,s=np.cos(RWA),np.sin(RWA)
U=(X-RWX)*c+(Z-RWZ)*s;V=-(X-RWX)*s+(Z-RWZ)*c
def w2(u,v):return RWX+u*c-v*s,RWZ+u*s+v*c

# 1. clean stochastic streaks but keep creases
m=cv2.medianBlur(h,5);m=cv2.bilateralFilter(m,5,40,1.6)
hi=ss(500,1100,G(h,12)); h=m*.93+h*.07
soft=G(h,3.); h=h*hi+(soft*.75+h*.25)*(1-hi)
# 2. glacial troughs: flat floors, steep walls
for a0,wk,am in((1.1e6,120,.36),):
    ch=((A>a0)&land).astype(np.uint8)
    d,lab=cv2.distanceTransformWithLabels(1-ch,cv2.DIST_L2,5,labelType=cv2.DIST_LABEL_PIXEL)
    ys,xs=np.nonzero(ch);lut=np.zeros(lab.max()+1,np.int64);lut[lab[ys,xs]]=ys*N+xs
    idx=lut[lab];hs=G(h,2)
    hc=hs.ravel()[idx];w=wk*(np.minimum(A.ravel()[idx],2.5e7)/1e6)**am
    hc=G(hc.astype(np.float32),7);w=G(w.astype(np.float32),5)
    fl=hc+4+70*(d*C/w)**3
    k=26.;t=np.clip(.5+.5*(fl-h)/k,0,1);cut=fl*(1-t)+h*t-k*t*(1-t);h0=h
    h=np.where(land,np.minimum(h,np.maximum(cut,hc)),h)
    cw=G(ss(2,25,h0-h).astype(np.float32),3);h=h*(1-cw)+G(h,4)*cw
# 3. crisp rock relief on steep ground
gy,gx=np.gradient(h,C);sl=np.hypot(gx,gy)
rn=1-np.abs(noise(420,3,4))
from scipy.spatial import cKDTree
def facets(cell,seed,warp):
    # chiselled planes carved into the real geometry
    q_=np.random.default_rng(seed);n=int((2*HALF/cell)**2);P=q_.uniform(-HALF,HALF,(n,2));g=q_.normal(0,.62,(n,2));o=q_.normal(0,.22,n)
    wx=(X+warp*noise(cell*1.2,seed+1,3)).ravel();wz=(Z+warp*noise(cell*1.2,seed+2,3)).ravel();D,i=cKDTree(P).query(np.stack([wx,wz],1),k=9,workers=2)
    # lower envelope of tilted shallow bowls: continuous, planar-looking faces, knife-edge ridges between them
    v=o[i]+((wx[:,None]-P[i,0])*g[i,0]+(wz[:,None]-P[i,1])*g[i,1])/cell+.42*(D/cell)**2
    return v.min(1).reshape(N,N).astype(np.float32)
rk=G((ss(.5,1.0,G(sl,2))*ss(300,800,h)).astype(np.float32),2)
h=h+rk*((rn-.3)*10+(facets(520,51,70)+.25)*105+(facets(200,61,26)+.25)*46+(facets(85,71,9)+.25)*15)
# 4. lake
LD=LD+130*noise(800,31,3)+30
e=np.hypot((X-2850)/2750,(Z-350)/1500)+.13*noise(1500,33,4)
h=np.where(LD<0,np.minimum(h,LH-2-85*ss(0,-330,LD)),h)
sh=np.maximum(LD,0);h=np.where(LD>=0,np.minimum(h,LH-2+sh*.10+ss(120,900,LD)*4000),h)   # gentle meadow shore
e0=np.hypot((X-2850)/2750,(Z-350)/1500);dam=LH+5+22*ss(.90,1.02,e0)-ss(1.04,1.7,e0)*400;dam=np.where(e0>.90,dam,-1e3);e=np.where(e0>.97,e0,np.minimum(e,1.5));h=np.maximum(h,np.where(e<1.6,dam,-1e3))
h=np.where((h<LH)&(e<.97),np.minimum(h,LH-1.5-(LH-h)*.6),h);h=np.where(np.abs(h-LH)<25,np.where(e<1.1,G(h,1.6),h),h)
def main(mask):   # biggest connected body only
    n,l,st_,_=cv2.connectedComponentsWithStats(mask.astype(np.uint8),connectivity=4);return l==1+st_[1:,4].argmax()
inE=e0<1.01;LK=main((h<LH)&inE);fillm=(h<LH+2.5)&inE&~cv2.dilate(LK.astype(np.uint8),np.ones((9,9))).astype(bool)
h=np.where(fillm,LH+2.5+.4*np.abs(noise(300,77,2)),h);LAKE=cv2.dilate(LK.astype(np.uint8),np.ones((5,5))).astype(bool)
# 5. airfield plateau + clear approaches
q=np.hypot(np.maximum(np.abs(U)-2050,0),np.maximum(np.abs(V+430)-660,0))
q=np.where(q>0,np.maximum(q+110*noise(600,41,3)*ss(0,250,q),0),0)
cap=RWH+np.maximum(0,np.abs(U)-2050)*.035+np.maximum(0,np.abs(V)-260-.12*np.maximum(np.abs(U)-1700,0))*.42+45*noise(500,42,4)*ss(150,700,np.abs(V)+.3*np.maximum(np.abs(U)-2050,0))
cap=np.maximum(cap,3)+ss(3000,4300,np.abs(U))*900+ss(900,1500,np.abs(V))*900
kk=50.;t=np.clip(.5+.5*(cap-h)/kk,0,1);sm=cap*(1-t)+h*t-kk*t*(1-t);h=np.where(land&(np.abs(U)>1800),sm,h)
t=ss(0,520,q);h=RWH*(1-t)+h*t
# 6. dish plateau
d=np.hypot(X-DX,Z-DZ);t=ss(DR-20,DR+230,d);h=DH*(1-t)+h*t
# 7. coast + sea floor
sd=np.where(h>0.5,0,1).astype(np.uint8);sd[~land]=1;sd=main(sd>0).astype(np.uint8);h=np.where((sd==0)&(h<2.5),2.5,h)
core=ss(0,520,q)<.999;sd[core]=0
dsea=cv2.distanceTransform(sd,cv2.DIST_L2,5)*C;dl=cv2.distanceTransform(1-sd,cv2.DIST_L2,5)*C
nb=noise(900,9,4)
sea=-(1.2+dsea*.055*(1+.4*nb)+ss(150,900,dsea)*55)
hl=np.maximum(h,.8);beach=np.minimum(hl,1.0+dl*.10)
flat=ss(.5,.22,G(sl,6));k=flat*ss(170,60,dl);hl=hl*(1-k)+beach*k
h=np.where(sd==1,np.maximum(sea,-90),hl);h=np.where(np.abs(h)<30,G(h,.8),h).astype(np.float32)

# 8. roads: least-cost path, graded into the hillside
M=512;st=N//M;hs=G(h,2)[::st,::st];wl=cv2.dilate(LAKE.astype(np.uint8),np.ones((9,9)))[::st,::st]>0;cs=C*st
off=[(a,b) for a in range(-3,4) for b in range(-3,4) if np.gcd(a,b)==1]
def path(p0,p1,gr):
    g=lambda p:(int(round((p[1]+HALF)/cs)),int(round((p[0]+HALF)/cs)))
    a,b=g(p0),g(p1);D=np.full((M,M),1e18);P=-np.ones((M,M),int);D[a]=0;Q=[(0,a)]
    while Q:
        d0,(j,i)=heapq.heappop(Q)
        if (j,i)==b:break
        if d0>D[j,i]:continue
        for dj,di in off:
            y,x=j+dj,i+di
            if not(0<=y<M and 0<=x<M) or hs[y,x]<4 or wl[y,x]:continue
            L=np.hypot(dj,di)*cs;gg=abs(hs[y,x]-hs[j,i])/L
            nd=d0+L*(1+(gg/gr)**3*4)
            if nd<D[y,x]:D[y,x]=nd;P[y,x]=j*M+i;heapq.heappush(Q,(nd,(y,x)))
    r=[b]
    while r[-1]!=a:r.append(divmod(P[r[-1]],M))
    pts=[p0]+[(x*cs-HALF,y*cs-HALF) for y,x in r[::-1][1:-1]]+[p1]
    for _ in range(3):
        q=[pts[0]]
        for u,v in zip(pts,pts[1:]):q+= [(u[0]*.75+v[0]*.25,u[1]*.75+v[1]*.25),(u[0]*.25+v[0]*.75,u[1]*.25+v[1]*.75)]
        pts=q+[pts[-1]]
    return np.array(pts)
gate=w2(-1500,-980);gate2=w2(900,-1000)
# south harbour: nearest coast below the runway
u0=-300;v0=300
while True:   # walk south until open sea
    x,z=w2(u0,v0);j,i=int((z+HALF)/C),int((x+HALF)/C)
    if h[j,i]<1.5 or v0>4600:break
    v0+=12
harb=w2(u0,v0-60);print('harbour v',v0)
_s=np.hypot(*np.gradient(G(h,2),C));_d=cv2.distanceTransform((~LAKE).astype(np.uint8),cv2.DIST_L2,5)*C
sc=np.hypot(X-3000,Z-1500)/900+G((_s>.25).astype(np.float32),18)*3+np.abs(_d-230)/200+(h<LH+4)*50+(q<250)*50+(h>520)*9
vj,vi=np.unravel_index(sc.argmin(),sc.shape);vil=(float(ax[vi]),float(ax[vj]));print('village',vil,h[vj,vi])
roads=[path(gate,(DX+290,DZ+210),.12),path(gate2,vil,.10),path(w2(-1750,-700),harb,.10)]
sdf=np.full((N,N),1e9,np.float32);prof=h.copy()
for r in roads:
    L=np.r_[0,np.cumsum(np.hypot(*np.diff(r,axis=0).T))];t=np.arange(0,L[-1],4.);px=np.interp(t,L,r[:,0]);pz=np.interp(t,L,r[:,1])
    ph=cv2.remap(h,((px+HALF)/C).astype(np.float32)[None],((pz+HALF)/C).astype(np.float32)[None],cv2.INTER_LINEAR)[0]
    pad=60;e=np.r_[np.full(pad,ph[0]),ph,np.full(pad,ph[-1])];ph=np.convolve(e,np.hanning(2*pad+1)/np.hanning(2*pad+1).sum(),'valid')
    print('road',round(L[-1]),'m  grade max',round(float(np.abs(np.gradient(ph,4)).max()),3))
    for a,b,y in zip(px,pz,ph):
        i0=int((a+HALF)/C);j0=int((b+HALF)/C);R=8;sl_=(slice(j0-R,j0+R+1),slice(i0-R,i0+R+1))
        dd=np.hypot(X[sl_]-a,Z[sl_]-b);k=dd<sdf[sl_];sdf[sl_]=np.where(k,dd,sdf[sl_]);prof[sl_]=np.where(k,y,prof[sl_])
t=ss(16,70,sdf);h=np.where(sdf<90,prof*(1-t)+h*t,h).astype(np.float32)

# ---- bakes
gy,gx=np.gradient(h,C);sl=np.hypot(gx,gy)
hh=cv2.resize(h,(1024,1024),interpolation=cv2.INTER_AREA);hh=np.maximum(hh,0);vis=np.zeros_like(hh);nd=24
for k in range(nd):
    a=2*np.pi*k/nd;mx=np.zeros_like(hh)
    for r in(1,2,3,4,6,8,11,15,20,27,36,48,64):
        T=np.float32([[1,0,np.cos(a)*r],[0,1,np.sin(a)*r]]);q_=cv2.warpAffine(hh,T,(1024,1024),flags=cv2.INTER_LINEAR|cv2.WARP_INVERSE_MAP,borderMode=cv2.BORDER_REPLICATE)
        mx=np.maximum(mx,(q_-hh)/(r*24))
    vis+=1-mx/np.sqrt(1+mx*mx)
ao=cv2.resize(vis/nd,(N,N),interpolation=cv2.INTER_CUBIC)
fl=np.clip((np.log10(np.maximum(A,144))-3.0)/4.,0,1);fl=G(fl.astype(np.float32),1.0)
n1=noise(1500,21,5);n2=noise(350,22,3)
f=ss(1500,1180,h+130*n1)*ss(22,60,h)*ss(1.05,.72,sl)*ss(-.55,.05,n1+.45*n2+ss(.12,.4,sl)*1.5-.35)
f*=ss(60,300,q)*ss(DR+30,DR+110,np.hypot(X-DX,Z-DZ))*ss(14,30,sdf)*cv2.erode((~LAKE).astype(np.float32),np.ones((5,5)))
np.save('h.npy',h)
def png(path,a,bits):
    if bits==16:raw=a.astype('>u2').tobytes();bpp=2;w=N*2;ct=0
    else:raw=a.astype(np.uint8).tobytes();bpp=a.shape[2];w=N*bpp;ct=2
    R=np.frombuffer(raw,np.uint8).reshape(N,w).astype(np.int16)
    up=np.zeros_like(R);up[1:]=R[:-1];le=np.zeros_like(R);le[:,bpp:]=R[:,:-bpp];ul=np.zeros_like(R);ul[1:,bpp:]=R[:-1,:-bpp]
    p=le+up-ul;pa,pb,pc=abs(p-le),abs(p-up),abs(p-ul);pr=np.where((pa<=pb)&(pa<=pc),le,np.where(pb<=pc,up,ul))
    F=((R-pr)&255).astype(np.uint8);o=np.empty((N,w+1),np.uint8);o[:,0]=4;o[:,1:]=F
    ck=lambda t,d:struct.pack('>I',len(d))+t+d+struct.pack('>I',zlib.crc32(t+d))
    open(path,'wb').write(b'\x89PNG\r\n\x1a\n'+ck(b'IHDR',struct.pack('>IIBBBBB',N,N,bits,ct,0,0,0))+ck(b'IDAT',zlib.compress(o.tobytes(),9))+ck(b'IEND',b''))
# 16-bit grey: metres = v/65535*4096-128, quantised to .125 m
q16=np.round((h+128)*8)*2;png('../site/assets/height.png',np.clip(q16,0,65535),16)
mk=np.dstack([np.clip(ao,0,1)*255,fl*255,np.clip(f,0,1)*255])
cv2.imwrite('../site/assets/masks.webp',mk[...,::-1].astype(np.uint8),[cv2.IMWRITE_WEBP_QUALITY,88])
png('../site/assets/roads.png',np.repeat(np.clip(sdf*2,0,255)[...,None],1,2),8) if False else cv2.imwrite('../site/assets/roads.png',np.clip(sdf*2,0,255).astype(np.uint8),[cv2.IMWRITE_PNG_COMPRESSION,9])
json.dump({'village':vil,'harbour':[float(harb[0]),float(harb[1])],'rd':[[[round(float(a)),round(float(b))] for a,b in r[::14]] for r in roads],'max':float(h.max()),'peak':[float(X.flat[h.argmax()]),float(Z.flat[h.argmax()])],'roads':[[[round(float(a)),round(float(b))] for a,b in r[::8]] for r in roads]},open('meta.json','w'))
print('max',h.max(),'at',X.flat[h.argmax()],Z.flat[h.argmax()],'forest',f.mean()/ (h>0).mean())
v=h.copy();v[LK]=0;shade(v,C,'p.png',1400);shade(v[1024-600:1024+300,500:1400],C,'p2.png',1100)
