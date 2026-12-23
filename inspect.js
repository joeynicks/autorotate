// Inspect screen: the real 3D helicopters, drawn with WebGL. Drag to turn, pinch or scroll to zoom, two fingers (or right-drag) to move.
// Models live in models/<key>.js and load only when looked at. Model space: x toward the nose, y toward the left side, z up.
(() => {
const NAMES = { r22: 'R22', r44: 'R44', tur: 'Chinook' };
const VIEWS = { // yaw, pitch (degrees), target [x, y, z], distance; one list per helicopter
  r22: { Side: [0, 6, [-10, 0, 3], 92], Front: [90, 6, [8, 0, 3], 62], Rear: [-90, 10, [-10, 0, 3], 84], Top: [0, 84, [-8, 0, 3], 110], Cockpit: [52, 16, [12, 0, 1], 27], Engine: [-38, 2, [-2, 0, -1], 26], 'Rotor head': [35, 14, [3, 0, 16], 17], Tail: [-28, 6, [-39, 0, 7], 28] },
  r44: { Side: [0, 6, [-16, 0, 3], 112], Front: [90, 6, [8, 0, 3], 70], Rear: [-90, 10, [-14, 0, 3], 100], Top: [0, 84, [-14, 0, 3], 130], Cockpit: [52, 16, [13, 0, 1], 29], 'Rotor head': [35, 14, [-1, 0, 19], 18], Tail: [-28, 6, [-51, 0, 8], 36] },
  tur: { Side: [0, 5, [0, 0, 2], 150], Front: [90, 8, [20, 0, 2], 90], Rear: [-90, 14, [-20, 0, 2], 110], Top: [0, 84, [0, 0, 2], 175], Cockpit: [55, 10, [42, 0, 0], 36], Engine: [38, 10, [-28, -6, 6], 30], 'Rotor head': [35, 18, [36, 0, 12.5], 26], Gear: [30, 2, [12.5, -8, -12], 22] } };
const START = { r22: [38, 14, [-9, 0, 3], 88], r44: [38, 14, [-15, 0, 3], 108], tur: [38, 14, [0, 0, 1], 158] };
const D = Math.PI / 180, clamp = (v, a, b) => Math.max(a, Math.min(b, v)), calm = matchMedia('(prefers-reduced-motion:reduce)').matches;
let gl, el, cv, P = {}, cur = 'r22', models = {}, waiting = {}, open = false, action = null, spin = true, last = 0, ang = 0, onClose, onPick, need = true, focusBack;
let cam = { yaw: 38, pit: 14, t: [0, 0, 0], d: 100 }, goal = { ...cam };

// ---------- small matrix helpers (column-major) ----------
const mul = (a, b) => { const o = new Float32Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3]; return o };
const persp = (f, asp, n, r) => { const t = 1 / Math.tan(f / 2); return new Float32Array([t / asp, 0, 0, 0, 0, t, 0, 0, 0, 0, (r + n) / (n - r), -1, 0, 0, 2 * r * n / (n - r), 0]) };
const basis = c => { // yaw 0 looks at the right side with the nose to the right, as in the game
  const cy = Math.cos(c.yaw * D), sy = Math.sin(c.yaw * D), cp = Math.cos(c.pit * D), sp = Math.sin(c.pit * D), back = [sy * cp, -cy * cp, sp], right = [cy, sy, 0];
  return { back, right, up: [back[1] * right[2] - back[2] * right[1], back[2] * right[0] - back[0] * right[2], back[0] * right[1] - back[1] * right[0]] } };

// ---------- shaders ----------
const VS = `#version 300 es
layout(location=0) in vec3 p;layout(location=1) in vec3 n;layout(location=2) in vec2 a;
uniform mat4 VP;uniform vec3 pv;uniform float ang;uniform int ax;uniform float sc;
out vec3 P,N,L;out float ao;flat out int mt;
vec3 rot(vec3 v){float c=cos(ang),s=sin(ang);return ax==0?v:ax==1?vec3(c*v.x-s*v.y,s*v.x+c*v.y,v.z):vec3(c*v.x-s*v.z,v.y,s*v.x+c*v.z);}
void main(){L=p*sc;P=rot(L-pv)+pv;N=rot(n);ao=a.y;mt=int(a.x*255.+.5);gl_Position=VP*vec4(P,1);}`;
const FS = `#version 300 es
precision highp float;precision highp int;
in vec3 P,N,L;in float ao;flat in int mt;out vec4 o;
uniform sampler2D cR,cL,mR,mL,fr;uniform vec3 eye,sun,sun2;uniform vec4 box;uniform vec3 paint,tint;uniform int kind,pass;uniform vec4 M[32];uniform float coat[32];
vec3 lin(vec3 c){return pow(c,vec3(2.2));}
vec3 sky(vec3 d,float r){float u=d.z;vec3 g=mix(vec3(.16,.17,.16),vec3(.30,.31,.30),smoothstep(-1.,0.,u)),s=mix(vec3(.86,.92,.98),vec3(.24,.45,.80),pow(clamp(u,0.,1.),.55));
 float e=.03+r*.6;vec3 c=mix(g,s,smoothstep(-e,e,u));float k=pow(max(dot(d,sun),0.),mix(900.,12.,sqrt(r)));return c+vec3(1.,.95,.86)*k*mix(5.,.5,sqrt(r));}
vec3 shade(vec3 n,vec3 v,vec3 col,float ro,float me,float co,float oc){
 float nl=max(dot(n,sun),0.),nl2=max(dot(n,sun2),0.),nv=max(dot(n,v),.02);vec3 h=normalize(sun+v);float nh=max(dot(n,h),0.),a=max(ro*ro,.02),a2=a*a,q=nh*nh*(a2-1.)+1.,D=a2/(3.1416*q*q),k=a*.5+.03;
 float G=1./((nl*(1.-k)+k)*(nv*(1.-k)+k)*4.);vec3 F0=mix(vec3(.04),col,me),F=F0+(1.-F0)*pow(1.-nv,5.)*(1.-ro*.7);
 vec3 amb=mix(vec3(.21,.21,.20),vec3(.52,.60,.70),n.z*.5+.5)*oc,sc=vec3(1.7,1.62,1.5)*nl*mix(.45,1.,oc)+vec3(.22,.25,.3)*nl2;
 vec3 r=reflect(-v,n);float so=mix(oc,1.,.25);
 vec3 c=col*(1.-me)*(amb+sc*.62)+sky(r,ro)*F*so+sc*F0*min(D*G,6.)*.8;
 float cf=(.04+.96*pow(1.-nv,5.))*co;return c*(1.-cf*.5)+sky(r,.05)*cf*so*.9;}
vec3 tone(vec3 c){c=c/(1.+max(max(c.r,max(c.g,c.b))-.8,0.)*.7);return pow(clamp(c,0.,1.),vec3(1./2.2));}
void main(){
 vec3 v=normalize(eye-P),n=normalize(N);bool back=!gl_FrontFacing;
 if(pass==1){vec4 m=M[mt];if(dot(n,v)<0.)n=-n;o=vec4(tone(shade(n,v,m.rgb,m.a,coat[mt]>=2.?1.:0.,mod(coat[mt],2.),ao)),1);return;}
 vec2 uv=vec2((L.x+box.x)/box.y,(box.z-L.z)/box.w),uf=vec2(kind==2?(L.y+10.)/20.:(L.y+7.)/14.,uv.y);bool right=L.y<0.;
 vec3 c=lin(right?texture(cR,uv).rgb:texture(cL,uv).rgb);vec2 mk=right?texture(mR,uv).rg:texture(mL,uv).rg;float f=texture(fr,uf).r,side=clamp((abs(N.y)-.3)*9.,0.,1.),g;
 vec2 px=vec2(1./float(textureSize(cR,0).x),1./float(textureSize(cR,0).y));
 vec2 hx=right?vec2(texture(mR,uv+vec2(px.x,0)).g-texture(mR,uv-vec2(px.x,0)).g,texture(mR,uv-vec2(0,px.y)).g-texture(mR,uv+vec2(0,px.y)).g):vec2(texture(mL,uv+vec2(px.x,0)).g-texture(mL,uv-vec2(px.x,0)).g,texture(mL,uv-vec2(0,px.y)).g-texture(mL,uv+vec2(0,px.y)).g);
 if(kind==2){float fm=(n.x>.33&&L.z>-1.75&&L.x>40.3)?1.:0.;if(L.x>42.6&&abs(n.y)>.13)side=1.;float gs=mk.r*side*(1.-fm),gf=f*fm;g=max(gs,gf);c=mix(paint,c,side);c=mix(c,vec3(.009,.012,.018),gf);}
 else{float st=L.x>(kind==0?10.3:12.7)?f:0.;g=mk.r*(1.-st);c=mix(c,paint,st);
  if(kind==0&&L.x<4.1&&L.z<6.5&&(n.x<-.78||n.z<-.8))c=vec3(.01,.01,.016);
  if(pass==0&&g>.5)discard;
  if(pass==2){if(g<=.5)discard;float nv=abs(dot(n,v)),F=.04+.96*pow(1.-nv,5.);if(back){o=vec4(tint*.02,.05);return;}vec3 r=reflect(-v,n),s=sky(r,.02)*F;float al=clamp(F*.8+(kind==1?.16:.07),0.,1.);o=vec4(tone(s)*.9+tint*.03,al);return;}
  if(back){vec3 q=-n;o=vec4(tone(shade(q,v,vec3(.12,.12,.135),.8,0.,0.,.62)),1);return;}}
 n=normalize(n-(vec3(1,0,0)*hx.x+vec3(0,0,1)*hx.y)*.55*side*(1.-g));
 float w=.93+.14*fract(sin(dot(floor(L.xz*.31),vec2(12.9,78.2)))*43758.5)*0.;
 o=vec4(tone(shade(n,v,c*w,mix(kind==2?.42:.27,.06,g),0.,kind==2?mix(.2,1.,g):.6,mix(ao,1.,g*.7))),1);}`;
const GV = `#version 300 es
layout(location=0) in vec3 p;uniform mat4 VP;uniform float z,sz;out vec2 q;void main(){q=p.xy;gl_Position=VP*vec4(p.xy*sz,z,1);}`;
const GF = `#version 300 es
precision highp float;in vec2 q;out vec4 o;uniform sampler2D sh;uniform float sz,sr;uniform vec3 eye;uniform vec2 pad;
float hs(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5);}
float ns(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hs(i),hs(i+vec2(1,0)),f.x),mix(hs(i+vec2(0,1)),hs(i+vec2(1,1)),f.x),f.y);}
void main(){vec2 w=q*sz;float r=length(w);float aa=fwidth(r)+.02;vec2 u=w/sr*.5+.5;float s=0.,t=0.;
 for(int i=0;i<40;i++){float a=float(i)*2.4+hs(w*7.)*1.2,d=sqrt(float(i)/40.);vec2 k=u+vec2(cos(a),sin(a))*d*.028+vec2(.006,-.008);s+=texture(sh,k).r;t+=1.;}s/=t;
 vec3 c=mix(vec3(.40,.42,.43),vec3(.47,.49,.49),ns(w*.35)*.6+ns(w*2.3)*.4);vec2 g=abs(fract((w+15.)/30.)-.5)*30.;float jw=fwidth(w.x)+.06;c*=mix(.86,1.,smoothstep(0.,jw+.18,min(15.-g.x,15.-g.y)));
 float R=pad.x,ln=smoothstep(aa,0.,abs(r-R)-.9);vec2 a=abs(w-vec2(pad.y,0));float H=max(step(abs(a.y-9.),1.3)*step(a.x,13.),step(a.x,1.3)*step(a.y,9.));c=mix(c,vec3(.93,.93,.9),max(ln,H*0.)*.85);
 c*=1.-.66*s;float f=smoothstep(1.,.45,length(q));o=vec4(c*f,f);}`;
const SV = `#version 300 es
layout(location=0) in vec3 p;uniform float sc,sr;void main(){gl_Position=vec4(p.xy*sc/sr,0,1);}`;
const SF = `#version 300 es
precision mediump float;out vec4 o;void main(){o=vec4(1);}`;
function program(v, f) {
  const p = gl.createProgram();
  for (const [t, s] of [[gl.VERTEX_SHADER, v], [gl.FRAGMENT_SHADER, f]]) { const q = gl.createShader(t); gl.shaderSource(q, s); gl.compileShader(q); if (!gl.getShaderParameter(q, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(q)); gl.attachShader(p, q) }
  gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(p));
  const u = {}; for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) { const n = gl.getActiveUniform(p, i).name.replace('[0]', ''); u[n] = gl.getUniformLocation(p, n) } return { p, u } }

// ---------- loading a model ----------
window.INSPECT_MODEL = (k, m) => { const w = waiting[k]; delete waiting[k]; w && w(m) };
function fetchModel(k) { return new Promise((ok, no) => { waiting[k] = ok; const s = document.createElement('script'); s.src = 'models/' + k + '.js'; s.onerror = () => { delete waiting[k]; s.remove(); no(Error('download')) }; s.onload = () => s.remove(); document.head.append(s) }) }
async function build(k) {
  const m = await fetchModel(k), raw = Uint8Array.from(atob(m.data), c => c.charCodeAt(0)), b = new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer());
  let at = 0; const parts = {};
  for (const [name, nv, ni] of m.groups) { // byte planes with running differences, undone here
    const v = new DataView(new ArrayBuffer(nv * 12)), i16 = new Int16Array(1), i8 = new Int8Array(1);
    for (let c = 0; c < 3; c++) { i16[0] = 0; for (let i = 0; i < nv; i++) { i16[0] += b[at + i] | b[at + nv + i] << 8; v.setInt16(i * 12 + c * 2, i16[0], true) } at += nv * 2 }
    for (let c = 0; c < 3; c++) { i8[0] = 0; for (let i = 0; i < nv; i++) { i8[0] += b[at + i]; v.setInt8(i * 12 + 6 + c, i8[0]) } at += nv }
    for (let c = 0; c < 2; c++) { for (let i = 0; i < nv; i++) v.setUint8(i * 12 + 9 + c, b[at + i]); at += nv }
    const ix = new Uint32Array(ni); let a = 0; for (let i = 0; i < ni; i++) { const z = (b[at + i] | b[at + ni + i] << 8 | b[at + 2 * ni + i] << 16 | b[at + 3 * ni + i] << 24) >>> 0; a += (z >>> 1) ^ -(z & 1); ix[i] = a } at += ni * 4;
    const vao = gl.createVertexArray(); gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, v.buffer, gl.STATIC_DRAW); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, ix, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.SHORT, true, 12, 0); gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.BYTE, true, 12, 6); gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 2, gl.UNSIGNED_BYTE, true, 12, 9); parts[name] = { vao, n: ni } }
  gl.bindVertexArray(null);
  const ani = gl.getExtension('EXT_texture_filter_anisotropic'), tex = {};
  await Promise.all(Object.entries(m.tex).map(async ([n, src]) => { const im = new Image(); im.src = src; await im.decode(); const t = tex[n] = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, im); gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); if (ani) gl.texParameterf(gl.TEXTURE_2D, ani.TEXTURE_MAX_ANISOTROPY_EXT, 8) }));
  // the shadow on the ground: the airframe seen from straight above
  const sh = gl.createTexture(), fb = gl.createFramebuffer(), SR = 80; gl.bindTexture(gl.TEXTURE_2D, sh); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1024, 1024, 0, gl.RGBA, gl.UNSIGNED_BYTE, null); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, sh, 0); gl.viewport(0, 0, 1024, 1024); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE); gl.useProgram(P.s.p); gl.uniform1f(P.s.u.sc, m.scale); gl.uniform1f(P.s.u.sr, SR);
  for (const n of ['body', 'parts']) { gl.bindVertexArray(parts[n].vao); gl.drawElements(gl.TRIANGLES, parts[n].n, gl.UNSIGNED_INT, 0) } gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  const M = new Float32Array(128), co = new Float32Array(32); m.mats.forEach((q, i) => { M.set([q[0], q[1], q[2], q[3]], i * 4); co[i] = Math.min(1.9, q[5]) + (q[4] > .5 ? 2 : 0) });
  const tex3 = { r22: 0, r44: 1, tur: 2 }[k]; return { parts, tex, sh, SR, M, co, piv: m.piv, scale: m.scale, ground: m.ground, kind: tex3 } }

// ---------- drawing ----------
const srgb = c => c.map(v => (v / 255) ** 2.2), PAINT = { r22: srgb([25, 30, 82]), r44: srgb([236, 238, 241]), tur: srgb([71, 75, 48]) };
function draw(m) {
  const w = cv.width, h = cv.height, B = basis(cam), e = cam.t.map((v, i) => v + B.back[i] * cam.d), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const V = new Float32Array([B.right[0], B.up[0], B.back[0], 0, B.right[1], B.up[1], B.back[1], 0, B.right[2], B.up[2], B.back[2], 0, -dot(B.right, e), -dot(B.up, e), -dot(B.back, e), 1]), VP = mul(persp(fov(), w / h, Math.max(.4, cam.d * .02), cam.d + 420), V);
  gl.viewport(0, 0, w, h); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); gl.enable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE);
  // light comes over the viewer's left shoulder, from above
  const S = [0, 1, 2].map(i => B.back[i] * .55 - B.right[i] * .5), s = Math.hypot(S[0], S[1], 1) || 1, sun = [S[0] / s, S[1] / s, Math.max(.75, S[2] + .75) / s], sl = Math.hypot(...sun), s2 = [B.right[0] * .8 + B.back[0] * .3, B.right[1] * .8 + B.back[1] * .3, .3], l2 = Math.hypot(...s2);
  if (e[2] > -m.ground) { gl.useProgram(P.g.p); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false); gl.uniformMatrix4fv(P.g.u.VP, false, VP); gl.uniform1f(P.g.u.z, -m.ground); gl.uniform1f(P.g.u.sz, 260); gl.uniform1f(P.g.u.sr, m.SR); gl.uniform2f(P.g.u.pad, m.kind == 2 ? 74 : 56, 0); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, m.sh); gl.uniform1i(P.g.u.sh, 0); gl.bindVertexArray(P.quad); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); gl.depthMask(true); gl.disable(gl.BLEND) }
  const u = P.m.u; gl.useProgram(P.m.p); gl.uniformMatrix4fv(u.VP, false, VP); gl.uniform1f(u.sc, m.scale); gl.uniform3fv(u.eye, e); gl.uniform3fv(u.sun, sun.map(v => v / sl)); gl.uniform3fv(u.sun2, s2.map(v => v / l2)); gl.uniform4fv(u.M, m.M); gl.uniform1fv(u.coat, m.co); gl.uniform1i(u.kind, m.kind); gl.uniform4fv(u.box, m.kind == 2 ? [50, 102, 22, 39] : [18, 42, 19, 27]); gl.uniform3fv(u.paint, PAINT[cur]); gl.uniform3f(u.tint, .5, .55, .6);
  ['cR', 'cL', 'mR', 'mL', 'f'].forEach((n, i) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, m.tex[n]); gl.uniform1i(u[n == 'f' ? 'fr' : n], i) });
  const go = (n, pass, ax = 0, a = 0, pv = [0, 0, 0]) => { gl.uniform1i(u.pass, pass); gl.uniform1i(u.ax, ax); gl.uniform1f(u.ang, a); gl.uniform3fv(u.pv, pv); gl.bindVertexArray(m.parts[n].vao); gl.drawElements(gl.TRIANGLES, m.parts[n].n, gl.UNSIGNED_INT, 0) };
  go('body', 0); go('parts', 1);
  for (const [n, q] of Object.entries(m.piv)) q[3] == 'y' ? go(n, 1, 1, -q[4] * ang + (n == 'm1' ? 1.05 : 0), [q[0], 0, 0]) : go(n, 1, 2, ang * 2.3, [q[0], 0, -q[1]]);
  if (m.kind < 2) { gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false); gl.enable(gl.CULL_FACE); gl.cullFace(gl.FRONT); go('body', 2); gl.cullFace(gl.BACK); go('body', 2); gl.depthMask(true); gl.disable(gl.CULL_FACE); gl.disable(gl.BLEND) } }
const fov = () => cv.width < cv.height ? 46 * D : 30 * D; // wider on an upright phone so the whole aircraft fits
const fit = () => cv.width < cv.height ? 1.62 * Math.max(.75, (cv.height / cv.width) / 1.9) : 1;
function frame(t) {
  if (!open) return; requestAnimationFrame(frame); const d = Math.min(.05, (t - last) / 1000 || 0); last = t; const k = calm ? 1 : 1 - Math.exp(-d * 11); let mv = 0;
  for (const q of ['yaw', 'pit', 'd']) { const x = goal[q] - cam[q]; mv += Math.abs(x); cam[q] += x * k } for (let i = 0; i < 3; i++) { const x = goal.t[i] - cam.t[i]; mv += Math.abs(x); cam.t[i] += x * k }
  if (spin) ang += d * 2.2; const r = Math.min(2, devicePixelRatio || 1), w = Math.round(cv.clientWidth * r), h = Math.round(cv.clientHeight * r); if (w && (cv.width != w || cv.height != h)) { cv.width = w; cv.height = h; need = true }
  const m = models[cur]; if (m && m.parts && (spin || mv > .002 || need)) { need = false; draw(m) } }

// ---------- moving the camera ----------
const LIM = { r22: [12, 150], r44: [12, 180], tur: [14, 260] }, BOX = { r22: [-46, 24, 12, 20], r44: [-58, 25, 12, 23], tur: [-54, 56, 16, 24] };
const keep = () => { const b = BOX[cur], g = goal; g.t[0] = clamp(g.t[0], b[0], b[1]); g.t[1] = clamp(g.t[1], -b[2], b[2]); g.t[2] = clamp(g.t[2], -14, b[3]); g.d = clamp(g.d, LIM[cur][0] * .5, LIM[cur][1] * fit()); g.pit = clamp(g.pit, -70, 88); need = true };
const turn = (dx, dy) => { goal.yaw -= dx * .38; goal.pit += dy * .3; keep() };
const move = (dx, dy) => { const B = basis(goal), k = 2 * goal.d * Math.tan(fov() / 2) / (cv.clientHeight || 1); for (let i = 0; i < 3; i++) goal.t[i] += (-B.right[i] * dx + B.up[i] * dy) * k; keep() };
const zoom = (f, x, y) => { const was = goal.d; goal.d *= f; keep(); if (x != null) { const r = cv.getBoundingClientRect(), g = 1 - goal.d / was, dx = x - r.left - r.width / 2, dy = y - r.top - r.height / 2, B = basis(goal), k = 2 * was * Math.tan(fov() / 2) / r.height * g; for (let i = 0; i < 3; i++) goal.t[i] += (B.right[i] * dx - B.up[i] * dy) * k; keep() } };
function look(v, snap) { let y = v[0]; while (y - goal.yaw > 180) y -= 360; while (y - goal.yaw < -180) y += 360; goal = { yaw: y, pit: v[1], t: [...v[2]], d: v[3] * (v[3] > 60 ? fit() : 1.15) }; keep(); if (snap || calm) cam = { ...goal, t: [...goal.t] } }

// ---------- the screen ----------
const CSS = `#insp{position:fixed;inset:0;z-index:50;background:linear-gradient(#3f8fcb,#a9d3e6 46%,#d9e8e4 58%,#b9c3bf);color:#fff;display:grid;grid-template-rows:auto 1fr auto;user-select:none;-webkit-user-select:none;overflow:hidden}
#insp[hidden]{display:none}#insp canvas{position:absolute;inset:0;width:100%;height:100%;touch-action:none;cursor:grab;outline-offset:-4px}#insp canvas:active{cursor:grabbing}
#insp .b{position:relative;z-index:1;display:flex;gap:8px;align-items:center;flex-wrap:wrap;pointer-events:none;padding:max(10px,env(safe-area-inset-top)) max(12px,env(safe-area-inset-right)) 0 max(12px,env(safe-area-inset-left))}
#insp .f{grid-row:3;padding:0 max(12px,env(safe-area-inset-right)) max(12px,env(safe-area-inset-bottom)) max(12px,env(safe-area-inset-left));justify-content:center}
#insp button{pointer-events:auto;min-height:44px;min-width:44px;padding:0 15px;border-radius:22px;background:#15171ad0;color:#fff;font-size:16px;font-weight:600;border:2px solid transparent;white-space:nowrap}#insp button.on{border-color:#ffc93c}#insp button:focus-visible{outline:3px solid #fff;outline-offset:2px}
#insp .x{margin-left:auto}#insp .v{display:flex;gap:6px;overflow-x:auto;max-width:100%;pointer-events:auto;scrollbar-width:none;padding:3px}#insp .v::-webkit-scrollbar{display:none}#insp .v button{flex:none;min-height:40px;padding:0 13px;font-size:15px}
#insp .z{position:absolute;z-index:1;right:max(12px,env(safe-area-inset-right));top:50%;transform:translateY(-50%);display:grid;gap:8px}#insp .z button{width:48px;min-height:48px;padding:0;font-size:24px;line-height:1}
#insp p{position:relative;z-index:1;grid-row:2;align-self:end;justify-self:center;margin:0 64px 8px;padding:5px 13px;border-radius:14px;background:#15171ab0;font-size:15px;text-align:center;pointer-events:none;transition:opacity .5s}#insp p.off{opacity:0}
@media(orientation:portrait){#insp .z{top:auto;transform:none;bottom:calc(136px + env(safe-area-inset-bottom))}#insp p{margin-right:76px}}@media(orientation:landscape){#insp .f{flex-wrap:nowrap}}@media(max-width:350px){#insp button{padding:0 11px}}@media(max-height:480px){#insp button{min-height:40px;font-size:15px}#insp .v button{min-height:36px}#insp .z button{width:42px;min-height:42px}}`;
let hintT;
const say = (t, stay) => { const p = el.querySelector('p'); p.textContent = t; p.classList.remove('off'); clearTimeout(hintT); if (!stay) hintT = setTimeout(() => p.classList.add('off'), 5000) };
const HINT = () => matchMedia('(pointer:coarse)').matches ? 'Drag to turn. Pinch to zoom. Two fingers to move.' : 'Drag to turn. Scroll to zoom. Right-drag to move.';
function setup() {
  const st = document.createElement('style'); st.textContent = CSS; document.head.append(st);
  el = document.createElement('div'); el.id = 'insp'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Inspect helicopter'); el.hidden = true;
  el.innerHTML = `<canvas tabindex="0" aria-label="3D helicopter. Arrow keys turn it, plus and minus zoom, W A S D move."></canvas><div class="b"><span class="hs" style="display:flex;gap:6px" role="group" aria-label="Helicopter">${Object.entries(NAMES).map(([k, n]) => `<button data-h="${k}">${n}</button>`).join('')}</span><button class="x">Close</button></div><p role="status"></p><div class="b f"><button class="r" aria-pressed="true">Stop rotors</button><div class="v" role="group" aria-label="Views"></div></div><div class="z"><button data-z=".72" aria-label="Zoom in">+</button><button data-z="1.39" aria-label="Zoom out">−</button></div>`;
  document.body.append(el); cv = el.querySelector('canvas');
  el.querySelector('.hs').onclick = e => { const k = e.target.dataset.h; if (k && k != cur) pick(k) }; el.querySelector('.x').onclick = () => action ? action.go(cur) : close(); // another page can put its own button here in place of Close
  el.querySelector('.r').onclick = e => { spin = !spin; e.target.textContent = spin ? 'Stop rotors' : 'Spin rotors'; e.target.setAttribute('aria-pressed', spin) };
  el.querySelector('.z').onclick = e => { const z = +e.target.dataset.z; if (z) zoom(z) };
  el.querySelector('.v').onclick = e => { const n = e.target.dataset.v; if (n) look(n == 'Reset' ? START[cur] : VIEWS[cur][n]) };
  const pt = new Map(); let mid = null;
  const two = () => { const [a, b] = [...pt.values()]; return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y) } };
  cv.addEventListener('pointerdown', e => { e.preventDefault(); cv.focus({ preventScroll: true }); try { cv.setPointerCapture(e.pointerId) } catch { } pt.set(e.pointerId, { x: e.clientX, y: e.clientY, m: e.button == 2 || e.button == 1 || e.shiftKey }); mid = pt.size == 2 ? two() : null });
  cv.addEventListener('pointermove', e => { const q = pt.get(e.pointerId); if (!q) return; const dx = e.clientX - q.x, dy = e.clientY - q.y; q.x = e.clientX; q.y = e.clientY;
    if (pt.size == 1) q.m ? move(dx, dy) : turn(dx, dy); else if (pt.size == 2) { const n = two(); if (mid && mid.d > 8 && n.d > 8) { zoom(mid.d / n.d, n.x, n.y); move(n.x - mid.x, n.y - mid.y) } mid = n } });
  for (const t of ['pointerup', 'pointercancel']) cv.addEventListener(t, e => { pt.delete(e.pointerId); mid = pt.size == 2 ? two() : null });
  cv.addEventListener('wheel', e => { e.preventDefault(); zoom(Math.exp(clamp(e.deltaY * (e.deltaMode ? 18 : 1), -160, 160) * (e.ctrlKey ? .009 : .0022)), e.clientX, e.clientY) }, { passive: false }); cv.addEventListener('contextmenu', e => e.preventDefault());
  cv.addEventListener('dblclick', e => zoom(.5, e.clientX, e.clientY));
  addEventListener('keydown', e => { if (!open || document.querySelector('dialog[open]')) return; e.stopImmediatePropagation(); const c = e.code, s = 24; if (c == 'Escape') return close();
    if (c == 'Tab') { const b = [...el.querySelectorAll('button,canvas')], i = b.indexOf(document.activeElement), n = b[(i + (e.shiftKey ? -1 : 1) + b.length) % b.length]; e.preventDefault(); n.focus(); return }
    const a = { ArrowLeft: () => turn(s, 0), ArrowRight: () => turn(-s, 0), ArrowUp: () => turn(0, s), ArrowDown: () => turn(0, -s), KeyA: () => move(s, 0), KeyD: () => move(-s, 0), KeyW: () => move(0, s), KeyS: () => move(0, -s), Equal: () => zoom(.85), NumpadAdd: () => zoom(.85), Minus: () => zoom(1.18), NumpadSubtract: () => zoom(1.18), KeyR: () => look(START[cur]) }[c]; if (a && !e.ctrlKey && !e.metaKey) { e.preventDefault(); a() } }, true);
  addEventListener('keyup', e => { if (open) e.stopImmediatePropagation() }, true);
  cv.addEventListener('webglcontextlost', e => { e.preventDefault(); models = {}; gl = null }); cv.addEventListener('webglcontextrestored', () => { if (start()) pick(cur) }) }
function start() {
  gl = cv.getContext('webgl2', { antialias: true, alpha: true, premultipliedAlpha: true }); if (!gl || !window.DecompressionStream) return false;
  P = { m: program(VS, FS), g: program(GV, GF), s: program(SV, SF) }; P.quad = gl.createVertexArray(); gl.bindVertexArray(P.quad); gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0]), gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0); gl.bindVertexArray(null); return true }
async function pick(k) {
  cur = k; onPick && onPick(k); el.querySelectorAll('[data-h]').forEach(b => { b.classList.toggle('on', b.dataset.h == k); b.setAttribute('aria-pressed', b.dataset.h == k) }); el.querySelector('.v').innerHTML = ['Reset', ...Object.keys(VIEWS[k])].map(n => `<button data-v="${n}">${n}</button>`).join(''); el.querySelector('.v').scrollLeft = 0;
  if (gl) gl.bindFramebuffer(gl.FRAMEBUFFER, null), gl.clear(gl.COLOR_BUFFER_BIT); look(START[k], true);
  if (!models[k]) { say('Loading the ' + NAMES[k] + '…', true); models[k] = build(k); try { models[k] = await models[k] } catch (e) { console.error(e); models[k] = null; if (cur == k) say("Couldn't load the " + NAMES[k] + '. Check your connection, then tap it again.', true); cur == k && (cur = ''); return } } else if (models[k].then) { say('Loading the ' + NAMES[k] + '…', true); return }
  if (cur == k) { need = true; look(START[k], true); say(HINT()) } }
function close() { if (action) return; open = false; el.hidden = true; onClose && onClose(); focusBack && focusBack.focus() }
window.Inspect = { open(k, o = {}) { if (!el) setup(); onClose = o.onClose; onPick = o.onPick; action = o.action || null; if (action) el.querySelector('.x').textContent = action.label; focusBack = document.activeElement; el.hidden = false; open = true; last = 0; const r = Math.min(2, devicePixelRatio || 1); cv.width = Math.round(cv.clientWidth * r); cv.height = Math.round(cv.clientHeight * r);
  let ok = gl; try { ok = gl || start() } catch (e) { console.error(e) } if (!ok) { cur = k; say("This browser can't show the 3D view.", true); el.querySelector('.x').focus(); return } cv.focus({ preventScroll: true }); pick(k); requestAnimationFrame(frame) }, get cam() { return { ...cam, goal, cur, ready: !!(models[cur] && models[cur].parts) } } };
})();
