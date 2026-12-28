// Island generator: tectonic uplift + stream-power erosion (sharp aretes, dendritic valleys)
// out: height.f32 (2048^2 metres), flow.f32, then post.py bakes the textures
#include <cstdio>
#include <cstdlib>
#include <cmath>
#include <vector>
#include <queue>
#include <algorithm>
#include <cstdint>
using namespace std;
typedef vector<float> F;
static const float HALF=12288.f;

static uint32_t hsh(int x,int y,int s){uint32_t h=x*374761393u+y*668265263u+s*2246822519u;h=(h^(h>>13))*1274126177u;h^=h>>16;h*=2654435761u;return h^(h>>15);}
static float grad(int ix,int iy,float fx,float fy,int s){float a=hsh(ix,iy,s)*(6.2831853f/4294967296.f);return cosf(a)*fx+sinf(a)*fy;}
static float noise(float x,float y,int s){int ix=floorf(x),iy=floorf(y);float fx=x-ix,fy=y-iy;
  float u=fx*fx*fx*(fx*(fx*6-15)+10),v=fy*fy*fy*(fy*(fy*6-15)+10);
  float a=grad(ix,iy,fx,fy,s),b=grad(ix+1,iy,fx-1,fy,s),c=grad(ix,iy+1,fx,fy-1,s),d=grad(ix+1,iy+1,fx-1,fy-1,s);
  return 1.5f*(a+(b-a)*u+(c-a)*v+(a-b-c+d)*u*v);}
static float fbm(float x,float y,int o,int s){float r=0,a=.5f;for(int i=0;i<o;i++){r+=a*noise(x,y,s+i);float t=x*1.62f+y*1.18f;y=-x*1.18f+y*1.62f;x=t;a*=.5f;}return r;}
static float ridged(float x,float y,int o,int s){float r=0,a=.5f,p=1;for(int i=0;i<o;i++){float n=1-fabsf(noise(x,y,s+i));n*=n;r+=a*n*p;p=n;float t=x*1.62f+y*1.18f;y=-x*1.18f+y*1.62f;x=t;a*=.5f;}return r;}
static float ss(float a,float b,float x){x=(x-a)/(b-a);x=x<0?0:x>1?1:x;return x*x*(3-2*x);}
static float mixf(float a,float b,float t){return a+(b-a)*t;}
static float segd(float px,float py,float ax,float ay,float bx,float by,float&t){float dx=bx-ax,dy=by-ay;t=((px-ax)*dx+(py-ay)*dy)/(dx*dx+dy*dy);t=t<0?0:t>1?1:t;return hypotf(px-ax-dx*t,py-ay-dy*t);}

// ---- layout (metres, +x east, +z south) shared with island.js
static const float RWX=2300,RWZ=5250,RWA=-0.14f,RWH=58;         // runway centre / heading / elevation
static const float DX=-2100,DZ=2650,DH=640,DR=450;                // dish plateau
static const float LX=2850,LZ=250,LH=330;                          // lake
static void rwLocal(float x,float z,float&u,float&v){float c=cosf(RWA),s=sinf(RWA);x-=RWX;z-=RWZ;u=x*c+z*s;v=-x*s+z*c;}
static float airfieldD(float x,float z){float u,v;rwLocal(x,z,u,v);v+=430;float a=max(fabsf(u)-2150+300,0.f),b=max(fabsf(v)-760+300,0.f);return hypotf(a,b)-300;}
static float lakeD(float x,float z){ // <0 inside, normalised
  float wx=x+500*noise(x/1500,z/1500,71),wz=z+420*noise(x/1300,z/1300,72);float t;
  float d=segd(wx,wz,LX-1500,LZ+700,LX+150,LZ-50,t);float d2=segd(wx,wz,LX+150,LZ-50,LX+1500,LZ+150,t);return min(d,d2)-430;}

static float landS(float x,float z){
  float wx=x+1500*fbm(x/5200,z/5200,4,11),wz=z+1500*fbm(x/5200,z/5200,4,21);
  float r=hypotf(wx/9900,(wz-100)/8700);
  float s=1-r+0.20f*fbm(x/3000,z/3000,5,31);
  float b=ridged(x/5600+3.1f,z/5600+1.7f,2,41);s-=0.16f*ss(.55f,.8f,b)*ss(.62f,.95f,r);
  float a=airfieldD(x,z);s=max(s,0.12f*(1-ss(60,620,a)));
  return s;}

static const float P[][3]={{-7600,900,.62f},{-6100,-1400,.85f},{-4300,-3300,.95f},{-1700,-3500,1.25f},{700,-4500,1.05f},{3300,-3900,1.15f},{5600,-2600,.95f},{7300,-500,.72f},{7700,1700,.45f}};
static const float Q[][3]={{-1700,-3500,1.f},{-1500,-1500,.72f},{-1900,300,.5f}};
static const float R[][3]={{-6100,-1400,.7f},{-5600,1300,.78f},{-5300,3800,.55f},{-5300,5200,.32f}};
static float rangeU(const float(*p)[3],int n,float x,float z,float w){float b=0;for(int i=0;i+1<n;i++){float t;float d=segd(x,z,p[i][0],p[i][1],p[i+1][0],p[i+1][1],t);float a=mixf(p[i][2],p[i+1][2],t)*expf(-d*d/(w*w));b=max(b,a);}return b;}
static float uplift(float x,float z,float s){
  float wx=x+700*fbm(x/2600,z/2600,3,51),wz=z+700*fbm(x/2600,z/2600,3,61);
  float u=rangeU(P,9,wx,wz,2300);u=max(u,rangeU(Q,3,wx,wz,1300));u=max(u,rangeU(R,4,wx,wz,1700));
  u=.10f+u*max(.25f,1+1.15f*fbm(x/2100,z/2100,3,81));
  {float d=hypotf(x+1700,z+3500);u=max(u,1.75f*expf(-d*d/(900.f*900.f)));}
  {float d=hypotf(x-DX,z-DZ);u=max(u,.55f*expf(-d*d/(900.f*900.f)));}
  u*=mixf(.35f,1,ss(0,.16f,s));
  float a=airfieldD(x,z);u*=mixf(.03f,1,ss(-100,1500,a));
  float l=lakeD(x,z);u*=mixf(.05f,1,ss(-150,900,l));
  return max(u,.004f);}

struct Grid{int n;float dx;F h,U,K,Sc,A;vector<uint8_t> land;vector<int> ord,rec;};
static void setup(Grid&g,int n){g.n=n;g.dx=2*HALF/n;int N=n*n;g.U.assign(N,0);g.K.assign(N,0);g.Sc.assign(N,0);g.A.assign(N,0);g.land.assign(N,0);
  #pragma omp parallel for
  for(int j=0;j<n;j++)for(int i=0;i<n;i++){int k=j*n+i;float x=(i)*g.dx-HALF,z=(j)*g.dx-HALF;float s=landS(x,z);g.land[k]=s>0&&i>1&&j>1&&i<n-2&&j<n-2;if(!g.land[k])continue;
    g.U[k]=uplift(x,z,s);g.K[k]=1+.7f*fbm(x/1400,z/1400,4,91);
    g.Sc[k]=1.02f+.95f*fbm(x/1100,z/1100,4,101)+.35f*ss(.8f,1.3f,g.U[k]);{float d=hypotf(x+1700,z+3500);g.Sc[k]+=.55f*expf(-d*d/(700.f*700.f));}g.Sc[k]=min(max(g.Sc[k],.62f),2.1f);}}
static int DI[8]={1,1,0,-1,-1,-1,0,1},DJ[8]={0,1,1,1,0,-1,-1,-1};
static uint32_t rs=12345;static inline float rnd(){rs^=rs<<13;rs^=rs>>17;rs^=rs<<5;return rs*(1.f/4294967296.f);}
struct E{float h;int k;bool operator<(const E&o)const{return h>o.h;}};
static void step(Grid&g,float dt,float K0,float kd){int n=g.n,N=n*n;static vector<uint8_t> vis;static F hf;vis.assign(N,0);hf=g.h;g.ord.clear();g.rec.assign(N,-1);
  priority_queue<E> q;
  for(int j=1;j<n-1;j++)for(int i=1;i<n-1;i++){int k=j*n+i;if(!g.land[k])continue;for(int d=0;d<8;d++){int m=k+DJ[d]*n+DI[d];if(!g.land[m]){hf[k]=max(hf[k],.01f);q.push({hf[k],k});vis[k]=1;g.rec[k]=m;break;}}}
  while(!q.empty()){E e=q.top();q.pop();int k=e.k;g.ord.push_back(k);for(int d=0;d<8;d++){int m=k+DJ[d]*n+DI[d];if(vis[m]||!g.land[m])continue;vis[m]=1;g.rec[m]=k;hf[m]=max(hf[m],hf[k]+.002f*(1+rnd()));q.push({hf[m],m});}}
  // stochastic steepest descent on the filled surface: breaks up D8 grid alignment
  float dl[8];for(int d=0;d<8;d++)dl[d]=hypotf(DI[d],DJ[d])*g.dx;
  for(int k:g.ord){float b=0;int r=-1;for(int d=0;d<8;d++){int m=k+DJ[d]*n+DI[d];float hm=g.land[m]?hf[m]:0;float s=(hf[k]-hm)/dl[d];if(s<=0)continue;s*=.55f+.9f*rnd();if(s>b){b=s;r=m;}}if(r>=0)g.rec[k]=r;}
  float ca=g.dx*g.dx;for(int k:g.ord)g.A[k]=ca;for(int i=g.ord.size()-1;i>=0;i--){int k=g.ord[i];if(g.land[g.rec[k]])g.A[g.rec[k]]+=g.A[k];}
  for(int k:g.ord){int r=g.rec[k];float d=(abs(k-r)==1||abs(k-r)==n)?g.dx:g.dx*1.41421f;float hr=g.land[r]?g.h[r]:0;float h0=g.h[k]+dt*g.U[k];
    float c=K0*g.K[k]*sqrtf(g.A[k])*dt/d;float h=(h0+c*hr)/(1+c);h=min(h,hr+g.Sc[k]*d);if(h<hr)h=hr+.001f*d;g.h[k]=h;}
  if(kd>0){static F t;t=g.h;
    #pragma omp parallel for
    for(int j=1;j<n-1;j++)for(int i=1;i<n-1;i++){int k=j*n+i;if(!g.land[k])continue;float L=t[k-1]+t[k+1]+t[k-n]+t[k+n]-4*t[k];g.h[k]=t[k]+kd*L;}}
}
static F up(const F&a,int n){int m=n*2;F b(m*m);
  #pragma omp parallel for
  for(int j=0;j<m;j++)for(int i=0;i<m;i++){float x=i*.5f,y=j*.5f;int ix=x,iy=y;float fx=x-ix,fy=y-iy;int x1=min(ix+1,n-1),y1=min(iy+1,n-1);b[j*m+i]=(a[iy*n+ix]*(1-fx)+a[iy*n+x1]*fx)*(1-fy)+(a[y1*n+ix]*(1-fx)+a[y1*n+x1]*fx)*fy;}
  return b;}
static void stat(Grid&g,const char*s){float m=0;double a=0;int c=0;for(size_t k=0;k<g.h.size();k++)if(g.land[k]){m=max(m,g.h[k]);a+=g.h[k];c++;}fprintf(stderr,"%s n=%d max=%.0f mean=%.0f land=%.2f\n",s,g.n,m,a/c,c/(float)g.h.size());}

int main(int argc,char**argv){
  float K0=argc>1?atof(argv[1]):1.f,U0=argc>2?atof(argv[2]):1.f;
  Grid g;setup(g,512);g.h.assign(512*512,0);for(size_t k=0;k<g.h.size();k++)if(g.land[k])g.h[k]=20+rnd()*30;
  float K=.0009f*K0;for(auto&u:g.U)u*=U0;
  for(int i=0;i<110;i++)step(g,2.5f*8,K*.1f,i<100?.01f:0);
  stat(g,"L0");
  for(int L=1;L<=2;L++){F h=up(g.h,g.n);int n=g.n*2;setup(g,n);for(auto&u:g.U)u*=U0;g.h=h;
    for(int j=0;j<n;j++)for(int i=0;i<n;i++){int k=j*n+i;if(!g.land[k]){g.h[k]=0;continue;}float x=i*g.dx-HALF,z=j*g.dx-HALF;float a=(L==1?95.f:42.f)*ss(120,900,g.h[k]);float f=L==1?380.f:170.f;g.h[k]=max(.5f,g.h[k]+a*(1.6f*ridged(x/f,z/f,3,120+L)-.6f));
      if(L==1){float d=hypotf(x-DX,z-DZ)*(1+.35f*fbm(x/700,z/700,3,131));g.h[k]=max(g.h[k],DH-(1.05f-.62f*ss(.1f,.9f,((x-DX)*.62f+(z-DZ)*.78f)/(hypotf(x-DX,z-DZ)+1)))*max(0.f,d-DR-40));
        // pyramidal horn: four concave faces
        float px=x+1700,pz=z+3500,ca=cosf(.5f),sa=sinf(.5f);float a1=fabsf(px*ca+pz*sa),b1=fabsf(-px*sa+pz*ca);float q=max(a1,b1*.86f)+.25f*min(a1,b1)+70*fbm(x/420,z/420,3,141);
        float hh=3420-1.95f*q+.00045f*q*q;if(q<1700)g.h[k]=max(g.h[k],hh);}}
    int st=L==1?34:16;for(int i=0;i<st;i++)step(g,L==1?9.f:4.f,K*.1f,0);
    stat(g,L==1?"L1":"L2");}
  FILE*f=fopen("raw_h.f32","wb");fwrite(g.h.data(),4,g.h.size(),f);fclose(f);
  f=fopen("raw_a.f32","wb");fwrite(g.A.data(),4,g.A.size(),f);fclose(f);
  F s(g.h.size());int n=g.n;
  #pragma omp parallel for
  for(int j=0;j<n;j++)for(int i=0;i<n;i++)s[j*n+i]=landS(i*g.dx-HALF,j*g.dx-HALF);
  f=fopen("raw_s.f32","wb");fwrite(s.data(),4,s.size(),f);fclose(f);
  #pragma omp parallel for
  for(int j=0;j<n;j++)for(int i=0;i<n;i++)s[j*n+i]=lakeD(i*g.dx-HALF,j*g.dx-HALF);
  f=fopen("raw_l.f32","wb");fwrite(s.data(),4,s.size(),f);fclose(f);
}
