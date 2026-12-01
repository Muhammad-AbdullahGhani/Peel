// Renders the original artwork and path-traces the studio walls on the GPU, in small tiles so the desktop stays responsive.
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';

const require = createRequire(new URL('../web/package.json', import.meta.url));
const { chromium } = require('playwright-core');
const [out, only] = process.argv.slice(2); mkdirSync(out, { recursive: true });

const COMMON = `#version 300 es
precision highp float; out vec4 o; uniform vec2 R; uniform float seed; uniform int mode;
float h1(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
float n2(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*f*(f*(f*6.-15.)+10.); return mix(mix(h1(i),h1(i+vec2(1,0)),f.x),mix(h1(i+vec2(0,1)),h1(i+vec2(1,1)),f.x),f.y); }
float fbm(vec2 p){ float s=0.,a=.5; for(int i=0;i<6;i++){ s+=a*n2(p); p=mat2(1.6,1.2,-1.2,1.6)*p+3.1; a*=.5; } return s; }
vec3 pal(float t, vec3 a, vec3 b, vec3 c, vec3 d){ t=clamp(t,0.,1.)*3.; return t<1.?mix(a,b,smoothstep(0.,1.,t)):t<2.?mix(b,c,smoothstep(0.,1.,t-1.)):mix(c,d,smoothstep(0.,1.,t-2.)); }
vec3 srgb(vec3 c){ c=max(c,0.); return mix(12.92*c,1.055*pow(c,vec3(1./2.4))-.055,step(.0031308,c)); }
`;
const ART = COMMON + `
// Anemone: hundreds of ruffled, translucent petals laid by golden angle, each lit and shadowed by the ones above.
vec3 bloom(vec2 p){
  vec3 bg=mix(vec3(.012,.05,.075),vec3(.045,.16,.2),smoothstep(-1.1,1.2,p.y+.35*p.x)); bg+=vec3(.10,.03,.13)*exp(-2.2*dot(p-vec2(.5,-.5),p-vec2(.5,-.5)));
  vec3 c=bg; float sh=1.; const int N=230;
  for(int i=0;i<N;i++){
    float k=float(i)/float(N), r=1.18*pow(1.-k,.62), a=float(i)*2.39996+.35*sin(float(i)*.37), len=mix(.50,.11,k), wid=len*mix(.50,.64,h1(vec2(float(i),3.)));
    vec2 q=p-vec2(cos(a),sin(a))*r*.56*vec2(1.,.94); q=mat2(cos(a),-sin(a),sin(a),cos(a))*q; float u=q.x/len, v=q.y/wid;
    float ru=.09*sin(u*9.+float(i))+.07*sin(u*21.+float(i)*2.3), w=sqrt(max(0.,1.-u*u))*(1.+ru*smoothstep(-.2,.9,u)); float d=abs(v)-w*.98; float px=1.6/R.y/wid;
    float shadow=smoothstep(.34,-.05,abs((q.y+.02)/wid)-sqrt(max(0.,1.-pow((q.x-.015)/len,2.)))); c*=1.-.15*shadow*smoothstep(1.1,.2,abs(u));
    float m=smoothstep(px,-px,d)*step(abs(u),1.); if(m<=0.) continue;
    float t=clamp(.5+.5*u,0.,1.), fold=.5+.5*cos(v*5.2/max(w,.12)+sin(u*5.+float(i))*1.2); float vein=.5+.5*sin(v*46.+u*6.+sin(u*13.+float(i)));
    vec3 base=pal(t*.62+.38*k, vec3(.10,.02,.16), vec3(.46,.10,.42), vec3(.95,.36,.56), vec3(1.,.83,.74));
    base=mix(base,base*base*1.5,.35*(1.-fold)); base*=.50+.62*t; base+=vec3(.95,.52,.66)*.28*pow(fold,3.)*t; base*=.96+.06*vein;
    float rim=smoothstep(.0,-.16,d); base+=vec3(1.,.82,.9)*(1.-rim)*.42*smoothstep(.1,1.,t); base=mix(base,base*vec3(.66,.82,1.18),.45*smoothstep(.2,1.2,length(p)));
    c=mix(c,base,m*mix(.90,.97,k));
  }
  float core=length(p-vec2(.0,.0)); c=mix(c,vec3(.12,.015,.11),smoothstep(.15,.05,core)*.82);
  for(int i=0;i<70;i++){ float a=float(i)*2.39996, r=.165*sqrt(float(i)/70.); vec2 s=vec2(cos(a),sin(a))*r; float d=length(p-s); float b=smoothstep(.0125,.009,d); vec3 sc=mix(vec3(1.,.72,.42),vec3(1.,.93,.78),h1(vec2(float(i),9.))); c=mix(c,sc*(.5+.8*smoothstep(.012,0.,length(p-s-vec2(-.004,.004)))),b); }
  c=pow(max(c,0.),vec3(1.32)); return c*1.02;
}
float f3(vec2 p){ float s=0.,a=.55; for(int i=0;i<3;i++){ s+=a*n2(p); p=mat2(.8,.6,-.6,.8)*p*1.85+3.1; a*=.36; } return s; }
float silkH(vec2 p){ vec2 q=vec2(f3(p*.55+1.7),f3(p*.55+vec2(8.3,2.8))); vec2 w=p+1.5*q; float f=f3(w*.6+vec2(2.*q.y,0.)); return .5*f+.5*(.5+.5*sin(7.5*f+3.4*q.x+w.x*.9-w.y*1.5)); }
vec3 silk(vec2 p, vec3 A, vec3 B, vec3 C, vec3 D){
  float e=.004; float h=silkH(p), hx=silkH(p+vec2(e,0.))-h, hy=silkH(p+vec2(0.,e))-h; vec3 n=normalize(vec3(-hx,-hy,e*1.15)); vec3 l=normalize(vec3(-.55,.7,.62)), v=vec3(0,0,1), H=normalize(l+v);
  float df=.5+.5*dot(n,l), sp=pow(max(dot(n,H),0.),38.), sp2=pow(max(dot(n,normalize(vec3(.7,-.2,.5)+v)),0.),14.), fr=pow(1.-n.z,2.2);
  vec3 c=pal(clamp(h*1.05-.06+.22*n.x,0.,1.),A,B,C,D); c*=.22+1.05*df*df; c+=D*sp*.65+C*sp2*.22; c+=mix(B,D,.5)*fr*.32; return c;
}
// Glass spheres with dispersion over a soft gradient.
vec3 sky(vec3 d){ float t=.5+.5*d.y; vec3 c=mix(vec3(.02,.004,.05),vec3(.30,.10,.42),smoothstep(.1,1.,t)); c+=.9*pal(fract(t*1.15+.35*d.x+.5),vec3(.02,.06,.28),vec3(.55,.06,.48),vec3(1.,.36,.36),vec3(.16,.50,.95))*smoothstep(.15,.95,abs(d.x)+.35*abs(d.y)); c+=vec3(1.,.48,.60)*pow(max(dot(d,normalize(vec3(-.7,.25,.3))),0.),5.)*1.1; c+=vec3(.35,.55,1.)*pow(max(dot(d,normalize(vec3(.8,.1,.2))),0.),6.)*.95; c+=vec3(1.)*smoothstep(.965,.985,dot(d,normalize(vec3(-.35,.8,.5))))*2.6; return c; }
vec4 S[9]; void balls(){ S[0]=vec4(0.,.05,0.,.74); S[1]=vec4(-1.02,-.42,.3,.40); S[2]=vec4(.98,.44,.12,.46); S[3]=vec4(.62,-.62,.62,.28); S[4]=vec4(-.62,.80,.22,.27); S[5]=vec4(1.35,-.48,-.4,.34); S[6]=vec4(-1.42,.42,-.5,.36); S[7]=vec4(.12,-1.0,.4,.16); S[8]=vec4(-.18,1.12,-.2,.15); }
float hit(vec3 ro, vec3 rd, out int id, out bool inside){ float b=1e9; id=-1; inside=false; for(int i=0;i<9;i++){ vec3 q=ro-S[i].xyz; float B=dot(q,rd), C=dot(q,q)-S[i].w*S[i].w, D=B*B-C; if(D<0.) continue; D=sqrt(D); float t=-B-D; bool in1=false; if(t<.001){ t=-B+D; in1=true; } if(t>.001&&t<b){ b=t; id=i; inside=in1; } } return b; }
vec3 glass(vec2 p){
  balls(); vec3 col=vec3(0.);
  for(int ch=0;ch<3;ch++){ float ior=1.30+.05*float(ch); vec3 ro=vec3(p*1.32,3.2), rd=normalize(vec3(p*.10,-1.)); vec3 thr=vec3(1.), acc=vec3(0.);
    for(int k=0;k<9;k++){ int id; bool ins; float t=hit(ro,rd,id,ins); if(id<0){ vec3 bgc=k==0?mix(vec3(.028,.010,.05),vec3(.21,.06,.24),smoothstep(-1.2,1.3,p.y+.5*p.x)):sky(rd); acc+=thr*bgc; break; } vec3 P=ro+rd*t, n=(P-S[id].xyz)/S[id].w; float thick=1.; if(ins) n=-n; float eta=ins?ior:1./ior; float F=mix(.04,1.,pow(1.-max(dot(-rd,n),0.),5.)); if(!ins) acc+=thr*F*sky(reflect(rd,n))*1.15; vec3 rf=refract(rd,n,eta); if(rf==vec3(0.)) rf=reflect(rd,n); else thr*=1.-F; if(!ins){ float tint=float(id)/9.; thr*=mix(vec3(1.),pal(fract(tint*1.7+.1),vec3(.98,.80,.92),vec3(.80,.78,1.),vec3(1.,.86,.80),vec3(.86,.95,1.)),.75); } ro=P+rf*.002; rd=rf; }
    col[ch]=acc[ch]; }
  return col*1.5;
}
vec3 planet(vec2 p){
  vec3 c=mix(vec3(.018,.012,.04),vec3(.06,.03,.12),smoothstep(-1.2,1.2,p.y)); float d=length(p-vec2(.06,-.12)), r=.80; float z=sqrt(max(0.,r*r-d*d)); vec3 n=normalize(vec3(p-vec2(.06,-.12),z)); vec3 l=normalize(vec3(-.62,.68,.30)); float df=smoothstep(-.28,1.,dot(n,l)); vec2 w=n.xy/(n.z+.55)*1.5; float b=fbm(vec2(w.x*.8,w.y*4.6)+1.6*fbm(w*1.6));
  vec3 s=pal(b*1.15-.05,vec3(.22,.06,.34),vec3(.58,.20,.62),vec3(.98,.48,.52),vec3(1.,.84,.68))*(.03+1.35*pow(df,1.5)); s+=vec3(.55,.36,1.)*pow(1.-n.z,3.)*.75*smoothstep(-.6,.7,dot(n,l)); c=mix(c,s,smoothstep(r+.0015,r-.0015,d)); c+=vec3(.48,.30,.95)*exp(-9.*max(d-r,0.))*.34*smoothstep(-1.2,.9,dot(normalize(p),l.xy))*step(r,d);
  vec2 q=p-vec2(.06,-.12); q=mat2(.94,.34,-.34,.94)*q; float e=length(q*vec2(1.,4.3)); float ring=smoothstep(.985,1.0,e)*smoothstep(1.46,1.42,e); float band=.35+.65*n2(vec2(e*46.,1.)); bool front=q.y<0.; if(front||d>r) c=mix(c,vec3(.95,.72,.80)*band*(.35+.9*smoothstep(1.3,-.9,q.x)),ring*.82); for(int i=0;i<1;i++){ vec2 g=floor(p*150.); float st=step(.9975,h1(g)); c+=st*vec3(.8,.8,1.)*h1(g+3.)*step(r+.02,d)*(1.-ring)*smoothstep(.5,.1,length(fract(p*150.)-.5)); }
  return c;
}
void main(){ vec3 c=vec3(0.); const int AA=3; for(int y=0;y<AA;y++) for(int x=0;x<AA;x++){ vec2 f=gl_FragCoord.xy+(vec2(x,y)+.5)/float(AA)-.5; vec2 p=(2.*f-R)/min(R.x,R.y);
  c+= mode==0?bloom(p*.92+vec2(0.,.02)): mode==1?silk(p*1.55+vec2(2.2,.4),vec3(.035,.012,.09),vec3(.22,.08,.46),vec3(.70,.36,.82),vec3(1.,.80,.84)): mode==2?glass(p): mode==3?planet(p): silk(p*1.45+vec2(7.4,3.1),vec3(.01,.045,.07),vec3(.03,.22,.30),vec3(.30,.62,.66),vec3(.96,.88,.82)); }
  c/=float(AA*AA); c=srgb(c*1.02); c+=(h1(gl_FragCoord.xy+seed)-.5)*.022; o=vec4(c,1.); }`;

const WALL = COMMON + `
uniform sampler2D prev; uniform float frame;
uint st; float rnd(){ st=st*747796405u+2891336453u; uint w=((st>>((st>>28u)+4u))^st)*277803737u; return float((w>>22u)^w)/4294967296.; }
// scene: plaster wall (z=0), floor, a hung poster with a slim frame, a big soft window light, leaves and bars in front of it
uniform vec2 PS; uniform vec3 wallC, lightC, fillC, camP, camT, lightP; uniform float fov, floorY, leafy, frameOn, lsz;
bool box(vec3 ro, vec3 rd, vec3 c, vec3 b, inout float T, out vec3 n){ vec3 m=1./rd, k=abs(m)*b, t1=-m*(ro-c)-k, t2=-m*(ro-c)+k; float tn=max(max(t1.x,t1.y),t1.z), tf=min(min(t2.x,t2.y),t2.z); if(tn>tf||tf<0.||tn<.0005||tn>T) return false; T=tn; n=-sign(rd)*step(t1.yzx,t1.xyz)*step(t1.zxy,t1.xyz); return true; }
float trace(vec3 ro, vec3 rd, out vec3 n, out int id){ float T=1e9; id=-1; n=vec3(0.); vec3 m; if(rd.z<0.){ float t=-ro.z/rd.z; if(t>.0005&&t<T){ T=t; n=vec3(0,0,1); id=0; } } if(rd.y<0.){ float t=(floorY-ro.y)/rd.y; if(t>.0005&&t<T&&(ro+rd*t).z>0.){ T=t; n=vec3(0,1,0); id=1; } }
  if(box(ro,rd,vec3(0,0,.02),vec3(PS,.02),T,m)){ id=2; n=m; } if(frameOn>.5){ float w=.022; if(box(ro,rd,vec3(0,PS.y+w,.03),vec3(PS.x+2.*w,w,.035),T,m)){ id=3; n=m; } if(box(ro,rd,vec3(0,-PS.y-w,.03),vec3(PS.x+2.*w,w,.035),T,m)){ id=3; n=m; } if(box(ro,rd,vec3(PS.x+w,0,.03),vec3(w,PS.y,.035),T,m)){ id=3; n=m; } if(box(ro,rd,vec3(-PS.x-w,0,.03),vec3(w,PS.y,.035),T,m)){ id=3; n=m; } } return T; }
float gobo(vec3 ro, vec3 to){ vec3 d=to-ro; float k=(2.1-ro.z)/d.z; if(k<0.||k>1.) return 1.; vec2 p=(ro+d*k).xy; float v=1.; if(leafy>1.5){ vec2 q=p-vec2(1.55,1.05); q=mat2(.96,.28,-.28,.96)*q; vec2 c=abs(fract(q*vec2(.78,.62))-.5); v*=step(c.x,.455)*step(c.y,.46); }
  if(leafy>.5){ for(int k=0;k<2;k++){ vec2 o=k==0?vec2(2.55,2.5):vec2(.55,-.35); float ang=k==0?-2.35:.62; vec2 q0=mat2(cos(ang),-sin(ang),sin(ang),cos(ang))*(p-o); q0.y+=.16*q0.x*q0.x; if(abs(q0.y)<.012&&q0.x>-.1&&q0.x<2.1) v=0.; for(int i=0;i<17;i++){ float f=float(i)/16.; float x=.12+f*1.85; for(int d=0;d<2;d++){ float sg=d==0?1.:-1.; float a=sg*(1.12-.55*f); vec2 l=q0-vec2(x,0.); l=mat2(cos(a),sin(a),-sin(a),cos(a))*l; float L=.80*(1.-.55*f)*smoothstep(-.08,.22,f); float u=l.x/L; if(u>0.&&u<1.&&abs(l.y+.10*u*u*sg)<.034*sin(3.14159*pow(u,.55))) v=0.; } } }  } return v; }
void main(){
  st=uint(gl_FragCoord.x)*1973u+uint(gl_FragCoord.y)*9277u+uint(frame)*26699u+1u; rnd(); rnd(); vec3 f=normalize(camT-camP), r=normalize(cross(f,vec3(0,1,0))), u=cross(r,f), sum=vec3(0.);
  for(int s=0;s<4;s++){ vec2 j=vec2(rnd(),rnd())-.5; vec2 p=(2.*(gl_FragCoord.xy+j)-R)/R.y; vec3 ro=camP, rd=normalize(f*fov+r*p.x+u*p.y), thr=vec3(1.), L=vec3(0.);
    for(int b=0;b<4;b++){ vec3 n; int id; float t=trace(ro,rd,n,id); if(id<0){ L+=thr*fillC*.9; break; } vec3 P=ro+rd*t, alb; float gloss=0.;
      if(id==0){ float tx=fbm(P.xy*5.), fine=fbm(P.xy*46.); alb=wallC*(.90+.16*tx)*(.97+.06*fine); vec2 e=vec2(.004,0.); vec2 g=vec2(fbm((P.xy+e)*38.)-fbm((P.xy-e)*38.),fbm((P.xy+e.yx)*38.)-fbm((P.xy-e.yx)*38.)); n=normalize(n-vec3(g*.55,0.)); }
      else if(id==1){ alb=wallC*.62*(.86+.22*fbm(P.xz*3.)); gloss=.10; } else if(id==2) alb=n.z>.5?vec3(.86):vec3(.7); else { alb=vec3(.035); gloss=.25; }
      vec3 lp=lightP+vec3((rnd()-.5)*lsz,(rnd()-.5)*lsz,0.); vec3 ld=lp-P; float d2=dot(ld,ld); ld/=sqrt(d2); float nl=max(dot(n,ld),0.); if(nl>0.){ vec3 nn; int ii; float tt=trace(P+n*.002,ld,nn,ii); if(tt*tt>d2) L+=thr*alb*lightC*nl*gobo(P,lp)*max(-ld.z*-1.,.2)*26./d2; }
      if(rnd()<gloss){ rd=reflect(rd,n); rd=normalize(rd+.12*(vec3(rnd(),rnd(),rnd())-.5)); ro=P+n*.002; thr*=.8; continue; }
      float a=6.2832*rnd(), z=2.*rnd()-1.; vec3 dir=normalize(n+vec3(sqrt(1.-z*z)*vec2(cos(a),sin(a)),z)*.999); ro=P+n*.002; rd=dir; thr*=alb; }
    sum+=min(L,vec3(8.)); }
  vec3 c=sum/4.; vec4 q=texelFetch(prev,ivec2(gl_FragCoord.xy),0); o=vec4(q.rgb+c,q.a+1.); }`;
const SHOW = COMMON + `uniform sampler2D prev; uniform float expo; void main(){ vec4 q=texelFetch(prev,ivec2(gl_FragCoord.xy),0); vec3 c=q.rgb/q.a*expo; vec2 v=gl_FragCoord.xy/R-.5; c*=1.-.35*dot(v,v); c=c/(1.+max(c-.75,0.)*.55); o=vec4(srgb(c)+(h1(gl_FragCoord.xy)-.5)*.012,1.); }`;

const b = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--force_high_performance_gpu'] });
const p = await b.newPage(); p.on('console', (m) => { if (!/ReadPixels|too many/.test(m.text())) console.log(m.text().slice(0, 500)); }); p.on('pageerror', (e) => console.log(e.message)); await p.setContent('<canvas id=c></canvas>');
await p.evaluate(() => {
  const c = document.getElementById('c'), g = c.getContext('webgl2', { preserveDrawingBuffer: true, antialias: false }); g.getExtension('EXT_color_buffer_float'); console.log('gpu', g.getParameter(g.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL).slice(0, 60));
  const sh = (t, s) => { const x = g.createShader(t); g.shaderSource(x, s); g.compileShader(x); if (!g.getShaderParameter(x, g.COMPILE_STATUS)) console.log(g.getShaderInfoLog(x)); return x; };
  window.prog = (f) => { const P = g.createProgram(); g.attachShader(P, sh(g.VERTEX_SHADER, '#version 300 es\nvoid main(){ vec2 p=vec2(gl_VertexID&1,gl_VertexID>>1)*4.-1.; gl_Position=vec4(p,0.,1.); }')); g.attachShader(P, sh(g.FRAGMENT_SHADER, f)); g.linkProgram(P); return P; };
  window.uni = (P, u) => { g.useProgram(P); for (const [k, v] of Object.entries(u)) { const l = g.getUniformLocation(P, k); if (!l) continue; if (k === 'mode' || k === 'prev') g.uniform1i(l, v); else if (typeof v === 'number') g.uniform1f(l, v); else g[`uniform${v.length}fv`](l, v); } };
  window.tiles = async (w, h, T = 192) => { g.enable(g.SCISSOR_TEST); let n = 0; for (let y = 0; y < h; y += T) for (let x = 0; x < w; x += T) { g.scissor(x, y, T, T); g.drawArrays(g.TRIANGLES, 0, 3); g.flush(); if (++n % 6 === 0) { g.finish(); await new Promise((r) => setTimeout(r, 0)); } } g.disable(g.SCISSOR_TEST); };
  window.shot = (q) => new Promise((r) => c.toBlob((b) => { const f = new FileReader(); f.onload = () => r(f.result.split(',')[1]); f.readAsDataURL(b); }, 'image/jpeg', q));
  window.art = async (src, mode, w, h) => { c.width = w; c.height = h; g.viewport(0, 0, w, h); const P = prog(src); uni(P, { R: [w, h], mode, seed: mode + 1 }); await tiles(w, h, 128); return shot(0.93); };
  window.wall = async (src, show, w, h, u, n) => {
    c.width = w; c.height = h; g.viewport(0, 0, w, h); const P = prog(src), Q = prog(show), tex = [0, 1].map(() => { const t = g.createTexture(); g.bindTexture(g.TEXTURE_2D, t); g.texStorage2D(g.TEXTURE_2D, 1, g.RGBA32F, w, h); g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MIN_FILTER, g.NEAREST); g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MAG_FILTER, g.NEAREST); const f = g.createFramebuffer(); g.bindFramebuffer(g.FRAMEBUFFER, f); g.framebufferTexture2D(g.FRAMEBUFFER, g.COLOR_ATTACHMENT0, g.TEXTURE_2D, t, 0); g.clearColor(0, 0, 0, 0); g.clear(g.COLOR_BUFFER_BIT); return { t, f }; });
    for (let i = 0; i < n; i++) { uni(P, { ...u, R: [w, h], frame: i, prev: 0 }); g.bindTexture(g.TEXTURE_2D, tex[i % 2].t); g.bindFramebuffer(g.FRAMEBUFFER, tex[1 - (i % 2)].f); await tiles(w, h, 384); }
    uni(Q, { R: [w, h], prev: 0, expo: u.expo }); g.bindTexture(g.TEXTURE_2D, tex[n % 2].t); g.bindFramebuffer(g.FRAMEBUFFER, null); g.drawArrays(g.TRIANGLES, 0, 3); const r = await shot(0.94); tex.forEach((x) => { g.deleteTexture(x.t); g.deleteFramebuffer(x.f); }); return r;
  };
});
const save = (n, s) => { writeFileSync(`${out}/${n}.jpg`, Buffer.from(s, 'base64')); console.log(n, (s.length * 0.75 / 1e3 | 0), 'KB'); };
for (const [n, m] of [['bloom', 0], ['silk', 1], ['glass', 2], ['planet', 3], ['tide', 4]]) if (!only || only === 'art' || only === n) save(n, await p.evaluate(([s, m]) => art(s, m, 1800, 1800), [ART, m]));
const W = {
  hero: { w: 2800, h: 1400, n: 100, u: { PS: [1.2, 0.75], wallC: [0.63, 0.58, 0.76], lightC: [2.5, 2.3, 2.35], fillC: [0.46, 0.43, 0.64], camP: [-2.15, 0.0, 4.15], camT: [-1.0, 0.0, 0], lightP: [3.6, 2.9, 5.4], fov: 3.35, floorY: -4, leafy: 1, frameOn: 0, expo: 0.95, lsz: 0.42 } },
  studio: { w: 2400, h: 1400, n: 110, u: { PS: [1.44, 0.9], wallC: [0.63, 0.58, 0.76], lightC: [2.5, 2.3, 2.35], fillC: [0.46, 0.43, 0.64], camP: [-1.35, 0.0, 4.2], camT: [0.06, 0.0, 0], lightP: [3.9, 3.0, 5.4], fov: 3.35, floorY: -4, leafy: 1, frameOn: 0, expo: 0.95, lsz: 0.42 } },
  gallery: { w: 1700, h: 2000, n: 90, u: { PS: [0.62, 0.93], wallC: [0.16, 0.085, 0.17], lightC: [1.0, 0.90, 0.95], fillC: [0.045, 0.035, 0.07], camP: [0.85, 0.0, 4.1], camT: [0.03, -0.06, 0], lightP: [0.7, 3.5, 3.0], fov: 3.05, floorY: -1.52, leafy: 0, frameOn: 1, expo: 1.22, lsz: 0.9 } },
};
for (const [n, k] of Object.entries(W)) if (!only || only === 'walls' || only === n) { const t = Date.now(); save(`wall-${n}`, await p.evaluate(([s, q, k]) => wall(s, q, k.w, k.h, k.u, k.n), [WALL, SHOW, k])); console.log('  traced in', ((Date.now() - t) / 1000).toFixed(0), 's'); const { camP, camT, fov, PS } = k.u, sub = (a, c) => a.map((v, i) => v - c[i]), nrm = (a) => { const l = Math.hypot(...a); return a.map((v) => v / l); }, cr = (a, c) => [a[1] * c[2] - a[2] * c[1], a[2] * c[0] - a[0] * c[2], a[0] * c[1] - a[1] * c[0]], dt = (a, c) => a.reduce((s, v, i) => s + v * c[i], 0), f = nrm(sub(camT, camP)), r = nrm(cr(f, [0, 1, 0])), u = cr(r, f); console.log('  quad', JSON.stringify([[-1, 1], [1, 1], [1, -1], [-1, -1]].map(([x, y]) => { const d = sub([x * PS[0], y * PS[1], 0.04], camP), z = dt(d, f); return [((dt(d, r) / z) * fov * k.h + k.w) / 2, (k.h - (dt(d, u) / z) * fov * k.h) / 2].map((v) => +v.toFixed(1)); }))); }
await b.close();
