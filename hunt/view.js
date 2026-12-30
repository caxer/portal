/* 畫面：讀模型和烘好的光、依時段調光、每間各自的反射、鏡子、曝光和色調。長度單位公尺。 */
import * as T from './lib/three.module.min.js?v=5c7e3c9307811666';

/* w：四層光（白天天光、傍晚天光、主燈、情境燈）各要多亮；key 是畫面平均要多亮，lim 是曝光範圍，wb 是把燈光的黃拉回多少 */
export const MODES = {
  day: { name: '白天', w: [[1, 1, 1], [0, 0, 0], [.1, .1, .1], [.2, .2, .2]], sun: 'day', bg: .72, ne: .5, key: .36, lim: [.5, 6], wb: .5, flat: 1.6 },
  dusk: { name: '傍晚', w: [[0, 0, 0], [1, 1, 1], [.3, .3, .3], [.5, .5, .5]], sun: 'dusk', bg: .62, ne: .45, key: .27, lim: [.4, 4], wb: .42, flat: 1.6 },
  night: { name: '夜晚', w: [[0, 0, 0], [.012, .016, .03], [.12, .12, .12], [1, 1, 1]], sun: null, bg: .42, ne: .75, key: .21, lim: [.3, 3], wb: .36, flat: 1.2 },
};
const FACE = 256, m4 = new T.Matrix4(), v3 = new T.Vector3();
/* 陽光影子多取幾點，邊緣才柔 */
T.ShaderChunk.shadowmap_pars_fragment = T.ShaderChunk.shadowmap_pars_fragment.replace(/shadow = \(\s*texture\( shadowMap, vec3\( shadowCoord\.xy \+ vogelDiskSample\( 0[\s\S]*?\) \* 0\.2;/, 'shadow=0.;for(int i=0;i<12;i++)shadow+=texture(shadowMap,vec3(shadowCoord.xy+vogelDiskSample(i,12,phi)*radius,shadowCoord.z));shadow/=12.;');
/* 畫進多重取樣畫面前先把亮度壓進 0～1，窗框這種明暗交界才不會有鋸齒；後製再還原。uFlat 是 0 就不壓 */
const FLAT = 'uniform float uFlat;vec3 flat3(vec3 c){c=clamp(c,0.,80.);return c/(1.+uFlat*max(c.r,max(c.g,c.b)));}\nvec3 open3(vec3 c){return c/max(.004,1.-uFlat*max(c.r,max(c.g,c.b)));}\n';

/* 玻璃：反射照實疊上去，越斜看越像鏡子；杯瓶的邊緣玻璃比較厚，顏色也比較深 */
const GLASS = /* glsl */`
#ifdef GLASS
{float s=1.-saturate(dot(normal,geometryViewDir)),f=.04+.96*pow(s,5.),b=mix(opacity,max(opacity,.45),s*s*s);f=2.*f/(1.+f);float a=1.-(1.-f)*(1.-b);
gl_FragColor=vec4(((radiance+min(reflectedLight.directSpecular*20.,vec3(6.)))*f+totalDiffuse*b*(1.-f))/a,a);}
#endif`;

/* 讀檔並回報進度 */
async function grab(url, tick) {
  const r = await fetch(url); if (!r.ok) throw Error(url + ' ' + r.status);
  if (!r.body) { const b = await r.arrayBuffer(); tick(b.byteLength); return new Uint8Array(b); }
  const rd = r.body.getReader(), a = []; let n = 0; for (;;) { const { done, value } = await rd.read(); if (done) break; a.push(value); n += value.length; tick(value.length); }
  const o = new Uint8Array(n); let k = 0; for (const v of a) { o.set(v, k); k += v.length; } return o;
}
/* 用 createImageBitmap：分頁在背景時 img.decode() 會一直等到畫面更新才好 */
const picture = async (url, tick, flip = true) => createImageBitmap(new Blob([await grab(url, tick)], { type: 'image/jpeg' }), { imageOrientation: flip ? 'flipY' : 'none', premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
/* 模型存成 PNG（build/export.mjs 的 png）：直接解開位元組，不經過畫布，數字才不會被瀏覽器改動 */
async function unpng(a) {
  const v = new DataView(a.buffer, a.byteOffset, a.length), idat = []; let row = 0;
  for (let k = 8; k < a.length;) { const n = v.getUint32(k), t = v.getUint32(k + 4); if (t === 0x49484452) row = v.getUint32(k + 8) * 3; if (t === 0x49444154) idat.push(a.subarray(k + 8, k + 8 + n)); k += n + 12; }
  const u = new Uint8Array(await new Response(new Blob(idat).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer()), h = u.length / (row + 1);
  for (let y = 0; y < h; y++) u.copyWithin(y * row, y * (row + 1) + 1, (y + 1) * (row + 1));
  return u;
}
/* 還原差分和分開放的位元組（和 build/export.mjs 的 plane 相反） */
function unplane(u, { n, comps, bytes, at }, A) {
  const o = new A(n * comps); let w = at;
  for (let c = 0; c < comps; c++) { let last = 0; for (let k = 0; k < n; k++) { let d = 0; for (let b = 0; b < bytes; b++) d |= u[w + b * n + k] << b * 8; last = last + d | 0; o[k * comps + c] = last; } w += n * bytes; }
  return o;
}

const COMMON = /* glsl */`
vec3 octN(vec2 e){vec3 v=vec3(e,1.-abs(e.x)-abs(e.y));if(v.z<0.)v.xy=(1.-abs(v.yx))*vec2(v.x>=0.?1.:-1.,v.y>=0.?1.:-1.);return normalize(v);}`;
const VERT = /* glsl */`${COMMON}
varying vec3 vWP;
#ifdef BAKE_VX
attribute vec4 e0;attribute vec4 e1;attribute vec4 e2;attribute vec4 e3;uniform vec3 uW[4];centroid varying vec3 vE;
vec3 rgbe(vec4 v){return v.rgb*exp2(v.a*255.-128.);}
#endif
#ifdef BAKE_LM
attribute vec2 lmuv;centroid varying vec2 vLm;
#endif
#ifdef SWAY
uniform float uTime;
#endif
void main() {`;
const FRAG = /* glsl */`
varying vec3 vWP;uniform vec3 uPos,uBoxA,uBoxB;uniform vec3 uGlow;
#ifdef REED
uniform sampler2D uFar;uniform float uFarK;
#endif
#ifdef BAKE_VX
centroid varying vec3 vE;
#endif
#ifdef BAKE_LM
centroid varying vec2 vLm;uniform sampler2D uLm;
/* 三次內插（取四點），斜斜的影子邊緣才不會一階一階 */
vec3 lmap(vec2 p){vec2 s=vec2(textureSize(uLm,0));p=p*s-.5;vec2 f=fract(p),e=1.-f,w0=e*e*e/6.,w1=(4.-6.*f*f+3.*f*f*f)/6.,w3=f*f*f/6.,g=w0+w1,a=(p-f-.5+w1/g)/s,b=(p-f+1.5+w3/(1.-g))/s;
return mix(mix(texture2D(uLm,b),texture2D(uLm,vec2(a.x,b.y)),g.x),mix(texture2D(uLm,vec2(b.x,a.y)),texture2D(uLm,a),g.x),g.y).rgb;}
#endif
float lum(vec3 c){return dot(c,vec3(.2126,.7152,.0722));}
${FLAT}`;
const MAPS = /* glsl */`
vec3 irr0=getIBLIrradiance(nonPerturbedNormal);
#if defined(BAKE_VX)
vec3 bE=max(vE,0.);
#elif defined(BAKE_LM)
vec3 bE=max(lmap(vLm),0.);
#else
vec3 bE=irr0;
#endif
float so=clamp(lum(bE)/(lum(irr0)+1e-3),0.,1.);
#ifdef USE_NORMALMAP
bE*=clamp(pow((lum(getIBLIrradiance(normal))+1e-3)/(lum(irr0)+1e-3),1.6),.55,1.6);
#endif
iblIrradiance+=bE;
radiance+=getIBLRadiance(geometryViewDir,geometryNormal,material.roughness)*mix(so,1.,.35*(1.-material.roughness));`;
const REFL = `reflectVec = transformDirectionByInverseViewMatrix( reflectVec, viewMatrix );`;
const BOX = `${REFL}
vec3 bq=((step(vec3(0.),reflectVec)*(uBoxB-uBoxA)+uBoxA)-vWP)/(reflectVec+vec3(1e-5));float bk=min(min(bq.x,bq.y),bq.z);
reflectVec=normalize(mix(vWP+reflectVec*max(bk,.05)-uPos,reflectVec*max(bk,1.),roughness*roughness*.6));`;

/* 浴室下半窗的長虹玻璃：每 14 公釐一道圓棱，把窗外橫向揉開，看得到天光看不清楚人。兩間浴室的窗都朝北，直接查北面那張窗外照片 */
const REED = `
#ifdef REED
float rw=vWP.x/.014;vec2 reed=vec2(fract(rw)-.5,1.-smoothstep(.2,.7,fwidth(rw)));normal=normalize(normal+(viewMatrix*vec4(1.,0.,0.,0.)).xyz*reed.x*.9*reed.y);
#endif
`;
const FAR = `
#ifdef REED
{vec3 d=normalize(normalize(vWP-cameraPosition)+vec3(reed.x*.6*reed.y,0.,0.));float a=degrees(atan(d.x,-d.z)),e=degrees(asin(d.y))/62.,t=e;for(int i=0;i<4;i++)t-=(.42*t+.58*t*t*t-e)/(.42+1.74*t*t);
gl_FragColor=vec4(totalSpecular+totalDiffuse*.1+textureLod(uFar,vec2((mod(a+240.,360.)-180.)/150.,t*.5+.5),4.5).rgb*uFarK*.85,1.);}
#endif
`;

/* 全螢幕小步驟 */
const TRI = 'varying vec2 u;void main(){u=uv;gl_Position=vec4(position.xy,0.,1.);}';
class Pass {
  constructor(fs, uni) { this.m = new T.ShaderMaterial({ vertexShader: TRI, fragmentShader: 'varying vec2 u;\n' + fs, uniforms: uni, depthTest: false, depthWrite: false, blending: T.NoBlending }); this.s = new T.Scene(); const q = new T.Mesh(new T.PlaneGeometry(2, 2), this.m); q.frustumCulled = false; this.s.add(q); this.c = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1); }
  run(gl, to) { gl.setRenderTarget(to); gl.render(this.s, this.c); }
}

export async function createView(canvas, { onLoad = () => { }, lite = false } = {}) {
  const gl = new T.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false, depth: false });
  gl.toneMapping = T.NoToneMapping; gl.outputColorSpace = T.LinearSRGBColorSpace; gl.shadowMap.enabled = true; gl.shadowMap.type = T.PCFShadowMap; gl.shadowMap.autoUpdate = false; gl.info.autoReset = false;
  const aniso = Math.min(lite ? 4 : 8, gl.capabilities.getMaxAnisotropy());

  /* ── 讀檔 ── */
  const D = (await import('./scene.js?v=5c7e3c9307811666')).default, total = D.total; let got = 0; const tick = n => { got += n; onLoad(Math.min(1, got / total)); };
  /* 手機用一半大小的圖；上傳到顯示卡後就放掉記憶體裡那份，所以畫面遺失時直接重新載入 */
  const paint = async (url, flip = true, half = lite) => { let b = await picture(url, tick, flip); if (half) { const a = b; b = await createImageBitmap(a, { resizeWidth: a.width >> 1, resizeHeight: a.height >> 1, resizeQuality: 'medium', premultiplyAlpha: 'none', colorSpaceConversion: 'none' }); a.close(); } const t = new T.Texture(b); t.onUpdate = () => { t.onUpdate = null; b.close(); }; t.needsUpdate = true; return t; };
  canvas.addEventListener('webglcontextlost', () => location.reload());
  const tex = {}, names = [...new Set(Object.values(D.mats).map(m => m.t).filter(Boolean))];
  const loadTex = async (n, kind) => { const t = await paint(`tex/${n}_${kind}.${kind === 'c' ? 'webp' : 'jpg'}`); t.wrapS = t.wrapT = T.RepeatWrapping; t.anisotropy = aniso; t.colorSpace = kind === 'c' ? T.SRGBColorSpace : T.NoColorSpace; const m = Object.values(D.mats).find(q => q.t === n).tile; t.repeat.set(1 / (2000 * m[0]), 1 / (2000 * m[1])); return t; };
  /* 沒載到就忘掉，下次切到這個時段才會再抓一次 */
  const views = {}, viewTex = n => views[n] ??= paint(`data/view_${n}.jpg`).then(t => { t.colorSpace = T.SRGBColorSpace; t.anisotropy = 4; if (n.startsWith('ne')) { t.wrapT = T.RepeatWrapping; t.anisotropy = 8; } return t; }, e => { delete views[n]; throw e; });
  const [bin, layers] = await Promise.all([
    grab('data/scene.png', tick).then(unpng),
    Promise.all(D.lm.layers.map(async n => { const t = await paint(`data/lm_${n}.webp`, false, false); t.flipY = false; t.generateMipmaps = false; t.minFilter = t.magFilter = T.NearestFilter; t.colorSpace = T.NoColorSpace; return t; })),
    ...names.map(async n => { const [c, m] = await Promise.all([loadTex(n, 'c'), loadTex(n, 'n')]); tex[n] = { c, n: m }; }),
    ...['sw_day', 'nw_day', 'ne_day'].map(viewTex),
  ]);

  /* ── 模型 ── */
  const pool = {}, BA = (a, n, norm) => new T.BufferAttribute(a, n, norm);
  for (const k in D.pools) {
    const p = D.pools[k], o = pool[k] = { position: BA(unplane(bin, p.pos, Uint16Array), 4, true), normal: BA(unplane(bin, p.oct, Int16Array), 2, true), uv: BA(unplane(bin, p.uv, Int16Array), 2, false), color: BA(unplane(bin, p.col, Uint8Array), 4, true) };
    if (p.lm) o.lmuv = BA(unplane(bin, p.lm, Uint16Array), 2, true);
    if (p.e) { const b = new T.InterleavedBuffer(unplane(bin, p.e, Uint8Array), 16); for (let q = 0; q < 4; q++) o['e' + q] = new T.InterleavedBufferAttribute(b, 4, q * 4, true); }
    o.index = BA(unplane(bin, p.idx, Int32Array), 1, false); o.index.array = new Uint32Array(o.index.array.buffer);
  }
  const cam = new T.PerspectiveCamera(60, 1, .04, 160); cam.rotation.order = 'YXZ';
  const scene = new T.Scene(), world = new T.Group(), zones = {}; scene.add(world);
  const U = { uW: { value: [0, 1, 2, 3].map(() => new T.Vector3()) }, uLm: { value: null }, uTime: { value: 0 }, uFlat: { value: 0 } };
  const glow = { main: { value: new T.Vector3() }, accent: { value: new T.Vector3() } };
  /* 每間的反射範圍和拍攝點 */
  const CEIL = { pub: 2.6, hall: 2.45, kitchen: 2.45, master: 2.8, closet: 2.45, mbath: 2.4, bath: 2.4, second: 2.8, small: 2.7, study: 2.8, balcony: 2.55 };
  for (const z of D.zones) {
    const rs = D.rooms.filter(r => z === 'pub' ? /living|dining|entry/.test(r.id) : r.id === z), xs = rs.flatMap(r => r.p.map(p => p[0] / 100)), ys = rs.flatMap(r => r.p.map(p => p[1] / 100)), a = new T.Vector3(Math.min(...xs), 0, z === 'pub' ? 8.9 : Math.min(...ys)), b = new T.Vector3(Math.max(...xs), CEIL[z], Math.max(...ys));
    const p = { pub: [4.3, 1.45, 10.75], hall: [3.96, 1.45, 5.6], second: [6.3, 1.5, 2.2], master: [1.9, 1.5, 3.9], study: [2.1, 1.5, 7.4], closet: [1.05, 1.4, 1.3], small: [5.5, 1.5, 4.9] }[z] ?? [(a.x + b.x) / 2, 1.45, (a.z + b.z) / 2];
    zones[z] = { a, b, p: new T.Vector3(...p), g: new T.Group(), env: null, mats: [] }; world.add(zones[z].g);
  }
  const mats = new Map(), mirrors = [], spin = [], S = D.range, O = D.off, frame = new T.Matrix4().makeScale(S, S, S).setPosition(...O);
  const material = b => {
    const key = [b.zone, b.mat, b.mode, b.ext].join(), c = mats.get(key); if (c) return c; const q = D.mats[b.mat], z = zones[b.zone], t = q.t && tex[q.t], soft = q.k === 'sheer', reed = !!q.haze && /bath/.test(b.zone), glass = q.k === 'glass' && !reed;
    const m = new T.MeshStandardMaterial({ map: t?.c ?? null, normalMap: t?.n ?? null, roughness: q.r, metalness: q.metal, vertexColors: true, side: q.two ? T.DoubleSide : T.FrontSide, transparent: soft || glass, depthWrite: !(soft || glass), opacity: soft ? .5 : glass ? (q.haze || .04) : 1 });
    m.color.setRGB(...q.mul); m.shadowSide = T.DoubleSide; if (t) m.normalScale.setScalar(q.nrm); m.envMap = z.env;
    m.defines ??= {}; if (b.mode === 'lm') m.defines.BAKE_LM = 1; if (b.mode === 'vx') m.defines.BAKE_VX = 1; if (soft) { m.defines.SHEER = 1; m.defines.SWAY = 1; } if (q.em) m.defines.GLOW = 1; if (reed) m.defines.REED = 1; if (glass) m.defines.GLASS = 1;
    const zero = { value: new T.Vector3() }, k = q.em ? { get value() { return glow[q.layer].value.clone().multiplyScalar(q.em); } } : zero;
    m.onBeforeCompile = s => {
      Object.assign(s.uniforms, U, { uPos: { value: z.p }, uBoxA: { value: z.a }, uBoxB: { value: z.b }, uGlow: k }, reed && { uFar: bgU.nw.uniforms.t, uFarK: bgU.nw.uniforms.k });
      /* 三角形邊緣的像素只取蓋得到的點，不然顏色往外推過頭，會冒出單顆黑點和亮線 */
      for (const k of ['vertex', 'fragment']) for (const c of ['color', 'normal']) s[k + 'Shader'] = s[k + 'Shader'].replace(`#include <${c}_pars_${k}>`, T.ShaderChunk[`${c}_pars_${k}`].replaceAll('varying ', 'centroid varying '));
      s.vertexShader = s.vertexShader.replace('void main() {', VERT).replace('#include <beginnormal_vertex>', 'vec3 objectNormal=octN(normal.xy);').replace('#include <color_vertex>', '#include <color_vertex>\nvColor.rgb*=vColor.rgb;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
#ifdef SWAY
{vec3 wq=(modelMatrix*vec4(transformed,1.)).xyz;float dn=clamp((2.5-wq.y)*.5,0.,1.);transformed.x+=dn*dn*(sin(uTime*.7+wq.z*1.7)+.5*sin(uTime*1.3+wq.z*3.1))*.0009;}
#endif`)
        .replace('#include <project_vertex>', `#include <project_vertex>
vWP=(modelMatrix*vec4(transformed,1.)).xyz;
#ifdef BAKE_VX
vE=rgbe(e0)*uW[0]+rgbe(e1)*uW[1]+rgbe(e2)*uW[2]+rgbe(e3)*uW[3];
#endif
#ifdef BAKE_LM
vLm=lmuv;
#endif`);
      s.fragmentShader = FRAG + s.fragmentShader
        .replace('#include <color_fragment>', `#ifdef GLOW
vec3 lampC=vColor.rgb*uGlow;
#else
#include <color_fragment>
#endif`)
        .replace('#include <roughnessmap_fragment>', `float roughnessFactor=roughness;
#ifdef USE_NORMALMAP
roughnessFactor*=texture2D(normalMap,vNormalMapUv).b;
#endif`)
        .replace('#include <normal_fragment_maps>', T.ShaderChunk.normal_fragment_maps.replace('#if defined( USE_PACKED_NORMALMAP )', '#if 1') + REED)
        .replace('#include <envmap_physical_pars_fragment>', T.ShaderChunk.envmap_physical_pars_fragment.replace(REFL, BOX))
        .replace('#include <lights_fragment_maps>', MAPS)
        .replace('#include <opaque_fragment>', '#include <opaque_fragment>' + FAR + GLASS + '\ngl_FragColor.rgb=flat3(gl_FragColor.rgb);')
        .replace('#include <emissivemap_fragment>', `#ifdef GLOW
#ifdef USE_MAP
lampC*=.35+.65*sampledDiffuseColor.rgb;
#endif
totalEmissiveRadiance+=lampC;
#endif
#ifdef SHEER
diffuseColor.a=1.-pow(1.-opacity,1./max(.22,abs(dot(normalize(vNormal),normalize(vViewPosition)))));
#endif`);
    };
    m.customProgramCacheKey = () => b.mode + (soft ? 's' : '') + (q.em ? 'g' : '') + (reed ? 'r' : glass ? 'c' : ''); z.mats.push(m); mats.set(key, m); return m;
  };
  /* 紗簾擋掉一半陽光：影子圖上隔一格挖一個洞，模糊後就是半透 */
  const veil = new T.MeshDepthMaterial({ side: T.DoubleSide }); veil.onBeforeCompile = s => { s.fragmentShader = s.fragmentShader.replace('void main() {', 'void main() {\nif(mod(floor(gl_FragCoord.x)+floor(gl_FragCoord.y),2.)<1.)discard;'); };
  const outer = new T.Group(), solid = new T.MeshBasicMaterial({ color: 0xb8ab99, shadowSide: T.DoubleSide }); outer.visible = false; scene.add(outer);
  /* 屋頂：只擋陽光，不然天花板和牆的交界會漏一條亮線 */
  { const o = new T.Mesh(new T.PlaneGeometry(9.4, 14), solid); o.rotation.x = -Math.PI / 2; o.position.set(4.3, 3.02, 6.4); o.castShadow = true; outer.add(o); }
  for (const b of D.batches) {
    const g = new T.BufferGeometry(), p = pool[b.mode]; for (const k in p) if (k !== 'index') g.setAttribute(k, p[k]); g.setIndex(p.index); g.setDrawRange(b.i[0], b.i[1] - b.i[0]);
    const [x, y, z, X, Y, Z] = b.box, r = Math.hypot(X - x, Y - y, Z - z) / 2; g.boundingSphere = new T.Sphere(new T.Vector3(((x + X) / 2 - O[0]) / S, ((y + Y) / 2 - O[1]) / S, ((z + Z) / 2 - O[2]) / S), r / S + .001);
    const q = D.mats[b.mat]; let mesh;
    if (b.ext) { mesh = new T.Mesh(g, solid); outer.add(mesh); mesh.matrixAutoUpdate = false; mesh.matrix.copy(frame); mesh.castShadow = true; continue; }
    if (q.k === 'mirror') { const i = p.index.array, a = [0, 1, 2].map(k => new T.Vector3().fromBufferAttribute(p.position, i[b.i[0] + k]).applyMatrix4(frame)), n = a[1].clone().sub(a[0]).cross(a[2].clone().sub(a[0])).normalize(); mesh = new T.Mesh(g, mirrorMat()); mirrors.push({ mesh, n, p: a[0], zone: b.zone, box: b.box }); } else mesh = new T.Mesh(g, material(b));
    mesh.matrixAutoUpdate = false; mesh.matrix.copy(frame); mesh.castShadow = !(q.k === 'glass' || q.k === 'mirror' || q.em); if (q.k === 'sheer') mesh.customDepthMaterial = veil; mesh.receiveShadow = true; mesh.renderOrder = q.k === 'glass' ? 3 : q.k === 'sheer' ? 2 : 0; mesh.userData = b; zones[b.zone].g.add(mesh);
    if (b.tag?.startsWith('spin:') && !matchMedia('(prefers-reduced-motion:reduce)').matches) { const [x, z] = b.tag.slice(5).split(',').map(Number); mesh.castShadow = false; spin.push({ mesh, to: new T.Matrix4().makeTranslation(x, 0, z), back: new T.Matrix4().makeTranslation(-x, 0, -z).multiply(frame) }); }
  }

  /* ── 窗外 ── */
  const outside = new T.Group(), backdrop = wall => new T.ShaderMaterial({ side: T.DoubleSide, depthWrite: wall, uniforms: { t: { value: null }, k: { value: 1 }, uFlat: U.uFlat }, vertexShader: 'varying vec2 q;void main(){q=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: FLAT + 'varying vec2 q;uniform sampler2D t;uniform float k;void main(){gl_FragColor=vec4(flat3(texture2D(t,q).rgb*k' + (wall ? '*mix(.45,1.,smoothstep(-.2,1.7,q.y))' : '') + '),1.);}' }), bgU = { sw: backdrop(false), nw: backdrop(false), ne: backdrop(true) }; scene.add(outside);
  const patch = (mat, az) => { const g = new T.BufferGeometry(), P = [], uv = [], ix = [], n = 40, m = 20; for (let j = 0; j <= m; j++) for (let i = 0; i <= n; i++) { const a = (az - 75 + i / n * 150 - 315) * Math.PI / 180, t = j / m * 2 - 1, e = 62 * (.42 * t + .58 * t ** 3) * Math.PI / 180; P.push(70 * Math.cos(e) * Math.sin(a), 70 * Math.sin(e), -70 * Math.cos(e) * Math.cos(a)); uv.push(i / n, j / m); } for (let j = 0; j < m; j++) for (let i = 0; i < n; i++) { const q = j * (n + 1) + i; ix.push(q, q + n + 1, q + n + 2, q, q + n + 2, q + 1); } g.setAttribute('position', new T.BufferAttribute(new Float32Array(P), 3)); g.setAttribute('uv', new T.BufferAttribute(new Float32Array(uv), 2)); g.setIndex(ix); const o = new T.Mesh(g, mat); o.position.set(4, 1.5, 6.5); o.frustumCulled = false; o.renderOrder = 1; outside.add(o); };
  patch(bgU.sw, 225); patch(bgU.nw, 330);
  /* 陽台對面的隔壁棟，和右手邊接過來的外牆：圖是三層樓 9.6 公尺，上下重複貼，越往天井底下越暗 */
  for (const [w, x, z, a, u] of [[6.4, 12.95, 3.1, -90, 0], [4.35, 10.78, 6.3, 180, .355]]) { const g = new T.PlaneGeometry(w, 30), q = g.attributes.uv; for (let k = 0; k < q.count; k++) q.setXY(k, u + q.getX(k) * w / 6.4, (q.getY(k) * 30 - 2.25) / 9.6); const o = new T.Mesh(g, bgU.ne); o.rotation.y = a * Math.PI / 180; o.position.set(x, 3, z); o.renderOrder = 1; outside.add(o); }

  /* 點地板時的落點圈：用深色，白天夜晚都看得到 */
  const ring = new T.Mesh(new T.PlaneGeometry(.56, .56), new T.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { a: { value: 0 } }, vertexShader: 'varying vec2 q;void main(){q=uv*2.-1.;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: 'varying vec2 q;uniform float a;void main(){float r=length(q),e=.42+.5*a*a,w=max(fwidth(r),.012);float k=smoothstep(w*2.,0.,abs(r-e)-.035)+.35*smoothstep(e,e-.3,r);gl_FragColor=vec4(.02,.012,.005,k*.5*min(1.,a*2.5));}' })); ring.rotation.x = -Math.PI / 2; ring.renderOrder = 1; ring.visible = false; scene.add(ring);
  const mark = (x, z) => { ring.position.set(x, .03, z); ring.material.uniforms.a.value = 1; ring.visible = true; };

  /* ── 太陽 ── */
  const sun = new T.DirectionalLight(0xffffff, 1), sh = sun.shadow, mid = new T.Vector3(4.2, 1.2, 6.4); sun.castShadow = true; sh.mapSize.setScalar(lite ? 2048 : 4096); Object.assign(sh.camera, { left: -8, right: 8, top: 8, bottom: -8, near: 1, far: 60 }); sh.bias = -.0002; sh.normalBias = .01; sh.radius = 3; scene.add(sun, sun.target); sun.target.position.copy(mid);

  /* 影子圖只在換時段時算一次：全部房間和外牆都要在場，畫面本身畫在一格大小的暫存上 */
  const dot = new T.WebGLRenderTarget(1, 1);
  function shadows() { outer.visible = true; showZones(null); gl.shadowMap.needsUpdate = true; gl.setRenderTarget(dot); gl.render(scene, cam); outer.visible = false; }

  /* ── 光照貼圖合成：四層依時段加起來，順便把 8 位元的色階抹平 ── */
  const lmRT = new T.WebGLRenderTarget(...D.lm.size, { type: T.HalfFloatType, depthBuffer: false, generateMipmaps: false }); U.uLm.value = lmRT.texture;
  const mixLm = new Pass(`uniform sampler2D a,b,c,d;uniform vec3 w[4];
vec3 f(sampler2D t){ivec2 p=ivec2(gl_FragCoord.xy);vec3 o=texelFetch(t,p,0).rgb,s=vec3(0.);float n=0.;for(int y=-2;y<=2;y++)for(int x=-2;x<=2;x++){vec3 v=texelFetch(t,p+ivec2(x,y),0).rgb;vec3 e=abs(v-o)*255.;float k=step(max(max(e.r,e.g),e.b),2.6);s+=v*k;n+=k;}return pow(s/n,vec3(${D.lm.gamma.toFixed(2)}))*${D.lm.max.toFixed(1)};}
void main(){vec3 s=vec3(0.);if(w[0].g>0.)s+=f(a)*w[0];if(w[1].g>0.)s+=f(b)*w[1];if(w[2].g>0.)s+=f(c)*w[2];if(w[3].g>0.)s+=f(d)*w[3];gl_FragColor=vec4(s,1.);}`, { a: { value: layers[0] }, b: { value: layers[1] }, c: { value: layers[2] }, d: { value: layers[3] }, w: U.uW });

  /* ── 鏡子 ── */
  function mirrorMat() { return new T.ShaderMaterial({ uniforms: { t: { value: null }, m: { value: new T.Matrix4() }, on: { value: 0 } }, vertexShader: 'uniform mat4 m;varying vec4 q;void main(){vec4 w=modelMatrix*vec4(position.xyz,1.);q=m*w;gl_Position=projectionMatrix*viewMatrix*w;}', fragmentShader: 'uniform sampler2D t;uniform float on;varying vec4 q;void main(){gl_FragColor=vec4(on>.5?texture2DProj(t,q).rgb*vec3(.93,.95,.94):vec3(.27,.25,.22),1.);}' }); }
  const mirRT = [0, 1].map(() => new T.WebGLRenderTarget(16, 16, { type: T.HalfFloatType, samples: lite ? 0 : 4 })), mcam = new T.PerspectiveCamera(), bias = new T.Matrix4().set(.5, 0, 0, .5, 0, .5, 0, .5, 0, 0, .5, .5, 0, 0, 0, 1);

  /* ── 反射探針 ── */
  const pm = new T.PMREMGenerator(gl), blank = new T.Scene(); blank.background = new T.Color(.4, .38, .35); const none = pm.fromScene(blank, 0, .1, 10, { size: FACE });
  for (const z in zones) { zones[z].env = none; for (const m of zones[z].mats) m.envMap = none.texture; }
  const showZones = list => { for (const z in zones) zones[z].g.visible = !list || list.includes(z); };
  function probe(name) {
    const z = zones[name], keep = U.uFlat.value; U.uFlat.value = 0; showZones(D.pvs[name]); for (const m of mirrors) m.mesh.visible = false;
    const old = z.env, rt = pm.fromScene(scene, 0, .05, 120, { size: FACE, position: z.p }); z.env = rt; for (const m of z.mats) m.envMap = rt.texture;
    if (old !== none) old.dispose(); for (const m of mirrors) m.mesh.visible = true; showZones(null); U.uFlat.value = keep;
  }

  /* ── 後製：光暈、曝光、色調 ── */
  const half = o => ({ type: T.HalfFloatType, depthBuffer: false, minFilter: T.LinearFilter, magFilter: T.LinearFilter, ...o }), main = new T.WebGLRenderTarget(16, 16, { type: T.HalfFloatType, samples: 4 }), lv = lite ? 5 : 6, down = [], up = []; for (let k = 0; k < lv; k++) { down.push(new T.WebGLRenderTarget(8, 8, half())); up.push(new T.WebGLRenderTarget(8, 8, half())); }
  const ev = [0, 1].map(() => new T.WebGLRenderTarget(1, 1, half({ minFilter: T.NearestFilter, magFilter: T.NearestFilter }))); let evi = 0;
  const pDown = new Pass(`${FLAT}uniform sampler2D t;uniform vec2 s;uniform float first;vec3 g(vec2 o){vec3 c=texture2D(t,u+o*s).rgb;return first>.5?min(open3(c),vec3(24.)):c;}
void main(){vec3 a=g(vec2(-1.,-1.))+g(vec2(1.,-1.))+g(vec2(-1.,1.))+g(vec2(1.,1.)),b=g(vec2(-2.,0.))+g(vec2(2.,0.))+g(vec2(0.,-2.))+g(vec2(0.,2.)),d=g(vec2(-2.,-2.))+g(vec2(2.,-2.))+g(vec2(-2.,2.))+g(vec2(2.,2.));gl_FragColor=vec4(g(vec2(0.))*.125+a*.125+b*.0625+d*.03125,1.);}`, { t: { value: null }, s: { value: new T.Vector2() }, first: { value: 0 }, uFlat: U.uFlat });
  const pUp = new Pass(`uniform sampler2D t,b;uniform vec2 s;uniform float r;void main(){vec3 c=vec3(0.);for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++)c+=texture2D(t,u+vec2(float(x),float(y))*s).rgb*(x==0?2.:1.)*(y==0?2.:1.);gl_FragColor=vec4(mix(texture2D(b,u).rgb,c/16.,r),1.);}`, { t: { value: null }, b: { value: null }, s: { value: new T.Vector2() }, r: { value: .62 } });
  const pEv = new Pass(`uniform sampler2D t,p;uniform float key,lo,hi,k;void main(){float s=0.,n=0.;vec3 a=vec3(1e-4);for(int y=0;y<12;y++)for(int x=0;x<12;x++){vec2 q=(vec2(float(x),float(y))+.5)/12.;float w=1.2-length(q-.5);vec3 c=texture2D(t,q).rgb;float l=dot(c,vec3(.2126,.7152,.0722));s+=log2(min(l,1.4)+.004)*w;a+=c/(1.+l*l)*w;n+=w;}vec3 o=vec3(clamp(key/exp2(s/n),lo,hi),clamp(a.r/a.g,.8,2.),clamp(a.b/a.g,.3,1.25));gl_FragColor=vec4(mix(texture2D(p,vec2(.5)).rgb,o,k),1.);}`, { t: { value: null }, p: { value: null }, key: { value: .2 }, lo: { value: .3 }, hi: { value: 4 }, k: { value: 1 } });
  const pOut = new Pass(`${FLAT}uniform sampler2D t,b,e;uniform float bl,fade,wb;
/* 柔和的底片曲線：暗部留細節，亮部慢慢收 */
vec3 film(vec3 x){const float m=.24,a=1.02,c=1.18,l=.42,P=1.;vec3 T0=m*pow(x/m,vec3(c)),L=m+a*(x-m);float l0=(P-m)*l/a,S0=m+l0,S1=m+a*l0,C2=a*P/(P-S1);vec3 S=P-(P-S1)*exp(-C2*(x-S0)/P);vec3 w0=1.-smoothstep(vec3(0.),vec3(m),x),w2=step(vec3(S0),x);return T0*w0+L*(1.-w0)*(1.-w2)+S*w2;}
float n(vec2 p){return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715))));}
/* 眼睛會適應燈光的顏色：把畫面的平均色往中性拉回 wb 的比例 */
void main(){vec3 a0=texture2D(e,vec2(.5)).rgb,g0=vec3(a0.g,1.,a0.b),g1=pow(g0,vec3(1.-wb)),Y=vec3(.2126,.7152,.0722);vec3 c=mix(open3(texture2D(t,u).rgb),texture2D(b,u).rgb,bl)*a0.r*g1/g0*(dot(g0,Y)/dot(g1,Y));
vec2 q=u-.5;c*=1.-dot(q,q)*.32;float y=dot(c,vec3(.2126,.7152,.0722));vec3 a=film(c),d=c*(film(vec3(y)).r/max(y,1e-4));c=clamp(mix(a,mix(d,vec3(1.),smoothstep(.6,1.6,y)*.6),.35),0.,1.);
c=mix(c*12.92,1.055*pow(c,vec3(1./2.4))-.055,step(.0031308,c));c+=(n(gl_FragCoord.xy)+n(gl_FragCoord.yx+7.)-1.)/255.;gl_FragColor=vec4(c*fade,1.);}`, { t: { value: null }, b: { value: null }, e: { value: null }, bl: { value: .05 }, fade: { value: 1 }, wb: { value: 0 }, uFlat: U.uFlat });

  let W = 16, H = 16, now = 'day', cur = null, dirty = [], fresh = true;
  function size(w, h, dpr) {
    W = Math.max(2, Math.round(w * dpr)); H = Math.max(2, Math.round(h * dpr)); gl.setPixelRatio(1); gl.setSize(W, H, false); main.setSize(W, H); let a = W, b = H; for (let k = 0; k < lv; k++) { a = Math.max(2, a >> 1); b = Math.max(2, b >> 1); down[k].setSize(a, b); up[k].setSize(a, b); } for (const r of mirRT) r.setSize(W >> (lite ? 1 : 0), H >> (lite ? 1 : 0)); cam.aspect = W / H; cam.updateProjectionMatrix();
  }
  /* 時段之間慢慢過渡 */
  const mixState = () => ({ w: MODES[now].w.map(v => v.slice()), sun: 0 });
  function apply(a) {
    a.w.forEach((v, k) => U.uW.value[k].set(...v)); glow.main.value.copy(U.uW.value[2]); glow.accent.value.copy(U.uW.value[3]); mixLm.run(gl, lmRT);
  }
  async function setMode(name) {
    const m = MODES[name]; const v = await Promise.all(['sw', 'nw', 'ne'].map(k => viewTex(`${k}_${name}`))); now = name;
    [bgU.sw, bgU.nw, bgU.ne].forEach((q, k) => { q.uniforms.t.value = v[k]; q.uniforms.k.value = k === 2 ? m.ne : m.bg; });
    if (m.sun) { const s = D.sun[m.sun]; sun.position.copy(mid).addScaledVector(v3.fromArray(s.dir), 30); sun.color.setRGB(...s.e.map(x => x / s.e[0])); sun.intensity = s.e[0] * .6; sun.updateMatrixWorld(); shadows(); } else sun.intensity = 0;
    U.uFlat.value = m.flat; cur = mixState(); apply(cur); dirty = D.zones.slice(); fresh = true;
  }
  const refresh = all => { while (dirty.length) { const z = dirty.shift(); if (zones[z].mats.length) probe(z); if (!all) break; } };

  const fr = new T.Frustum(), box = new T.Box3();
  function reflect() {
    let k = 0; fr.setFromProjectionMatrix(m4.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
    /* 畫面裡最近的兩面（手機一面）才算倒影 */
    const seen = mirrors.filter(m => { m.mesh.material.uniforms.on.value = 0; if (!m.mesh.parent.visible) return false; m.d = v3.copy(cam.position).sub(m.p).dot(m.n); if (m.d < .01 || m.d > 9) return false; box.min.set(...m.box.slice(0, 3)); box.max.set(...m.box.slice(3)); m.far = box.distanceToPoint(cam.position); return fr.intersectsBox(box); }).sort((a, b) => a.far - b.far).slice(0, lite ? 1 : 2);
    for (const m of seen) {
      const u = m.mesh.material.uniforms, d = m.d, rt = mirRT[k++], n = m.n, eye = cam.position.clone().addScaledVector(n, -2 * d), look = new T.Vector3(0, 0, -1).applyQuaternion(cam.quaternion).reflect(n).add(eye);
      mcam.up.set(0, 1, 0).applyQuaternion(cam.quaternion).reflect(n); mcam.position.copy(eye); mcam.lookAt(look); mcam.updateMatrixWorld(); mcam.matrixWorldInverse.copy(mcam.matrixWorld).invert(); mcam.projectionMatrix.copy(cam.projectionMatrix); mcam.near = cam.near; mcam.far = cam.far;
      u.m.value.copy(bias).multiply(mcam.projectionMatrix).multiply(mcam.matrixWorldInverse);
      /* 斜的近平面，切掉鏡子後面的東西 */
      const pl = new T.Plane().setFromNormalAndCoplanarPoint(n, m.p).applyMatrix4(mcam.matrixWorldInverse), c = new T.Vector4(pl.normal.x, pl.normal.y, pl.normal.z, pl.constant), pr = mcam.projectionMatrix, e = pr.elements, q = new T.Vector4((Math.sign(c.x) + e[8]) / e[0], (Math.sign(c.y) + e[9]) / e[5], -1, (1 + e[10]) / e[14]); c.multiplyScalar(2 / c.dot(q)); e[2] = c.x; e[6] = c.y; e[10] = c.z + 1 - .003; e[14] = c.w;
      const vis = Object.fromEntries(Object.entries(zones).map(([a, b]) => [a, b.g.visible])); showZones(D.pvs[m.zone]); m.mesh.visible = false; gl.setRenderTarget(rt); gl.clear(); gl.render(scene, mcam); m.mesh.visible = true; for (const a in vis) zones[a].g.visible = vis[a]; u.t.value = rt.texture;
    }
    for (const m of seen) m.mesh.material.uniforms.on.value = 1;
  }
  const zoneOf = (x, z) => { for (const r of D.rooms) { let c = false; const p = r.p; for (let i = 0, j = p.length - 1; i < p.length; j = i++) { const [a, b] = p[i], [d, e] = p[j]; if (b > z * 100 !== e > z * 100 && x * 100 < (d - a) * (z * 100 - b) / (e - b) + a) c = !c; } if (c) return r.id; } return null; };
  const big = id => /living|dining|entry/.test(id) ? 'pub' : id; let last = 'pub', fade = 1;
  function render(dt = .016) {
    gl.info.reset(); U.uTime.value += dt; for (const s of spin) { s.mesh.matrix.copy(s.to).multiply(m4.makeRotationY(U.uTime.value * .8)).multiply(s.back); s.mesh.matrixWorldNeedsUpdate = true; } if (ring.visible) { const a = ring.material.uniforms.a; a.value = Math.max(0, a.value - dt * 1.1); ring.visible = a.value > 0; } if (dirty.length) refresh(false); const id = zoneOf(cam.position.x, cam.position.z); if (id) last = big(id); showZones(D.pvs[last]); cam.updateMatrixWorld(); gl.setClearColor(0x000000, 1); reflect();
    gl.setRenderTarget(main); gl.clear(); gl.render(scene, cam);
    let src = main; for (let k = 0; k < lv; k++) { pDown.m.uniforms.t.value = src.texture; pDown.m.uniforms.s.value.set(1 / src.width, 1 / src.height); pDown.m.uniforms.first.value = k ? 0 : 1; pDown.run(gl, down[k]); src = down[k]; }
    const m = MODES[now], q = pEv.m.uniforms; q.t.value = down[lv - 1].texture; q.p.value = ev[evi].texture; q.key.value = m.key; [q.lo.value, q.hi.value] = m.lim; q.k.value = fresh ? 1 : 1 - Math.exp(-dt * 1.6); fresh = false; evi ^= 1; pEv.run(gl, ev[evi]);
    let s = down[lv - 1]; for (let k = lv - 2; k >= 0; k--) { pUp.m.uniforms.t.value = s.texture; pUp.m.uniforms.b.value = down[k].texture; pUp.m.uniforms.s.value.set(1 / s.width, 1 / s.height); pUp.run(gl, up[k]); s = up[k]; }
    const o = pOut.m.uniforms; o.t.value = main.texture; o.b.value = s.texture; o.e.value = ev[evi].texture; o.wb.value = m.wb; o.fade.value = fade; pOut.run(gl, null);
  }
  await setMode('day'); await gl.compileAsync(scene, cam);
  return { gl, cam, D, zones, size, render, setMode, refresh, zoneOf, mark, get mode() { return now; }, get busy() { return dirty.length; }, set fade(v) { fade = v; }, get fade() { return fade; }, reset: () => { fresh = true; }, scene, info: () => ({ calls: gl.info.render.calls, tris: gl.info.render.triangles }) };
}
