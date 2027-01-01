/* 遊戲自己加的東西共用的零件：木板、旋轉體、材質、接觸陰影、點到了沒。 */
import * as T from '../lib/three.module.min.js?v=015f44e6cf60b1d2';
import { MODES } from '../view.js?v=015f44e6cf60b1d2';

export const SIZE = .09, pub = id => /living|dining|entry/.test(id) ? 'pub' : id;

function geometry(P, N, U, I) {
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(new Float32Array(P), 3)); g.setAttribute('normal', new T.BufferAttribute(new Float32Array(N), 3)); g.setAttribute('uv', new T.BufferAttribute(new Float32Array(U), 2)); g.setIndex(I); g.computeBoundingSphere(); return g;
}
/* 幾塊板子拼起來，每塊是 [x0, y0, z0, x1, y1, z1]。uv 用公尺乘 2000，和展示間的木紋同一個單位 */
export function boards(list) {
  const P = [], N = [], U = [], I = [];
  for (const [x, y, z, X, Y, Z] of list) for (const n of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {
    const u = n[1] ? [1, 0, 0] : [n[2], 0, -n[0]], v = [n[1] * u[2] - n[2] * u[1], n[2] * u[0] - n[0] * u[2], n[0] * u[1] - n[1] * u[0]], c = [(x + X) / 2, (y + Y) / 2, (z + Z) / 2], s = [(X - x) / 2, (Y - y) / 2, (Z - z) / 2], o = P.length / 3, len = q => Math.abs(q[0] * s[0] + q[1] * s[1] + q[2] * s[2]);
    for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { P.push(...c.map((q, k) => q + (n[k] + u[k] * a + v[k] * b) * s[k])); N.push(...n); U.push((b * len(v) + c[1] + n[0]) * 2000, (a * len(u) + n[2]) * 2000); } I.push(o, o + 1, o + 2, o, o + 2, o + 3);
  }
  return geometry(P, N, U, I);
}
/* 側面輪廓 [[半徑, 高], …] 繞著 y 軸轉一圈，轉角保持俐落。輪廓由外側底部往上、再往內側走 */
export function lathe(line, seg = 40) {
  const P = [], N = [], U = [], I = [];
  for (let k = 0; k + 1 < line.length; k++) {
    const [r, y] = line[k], [R, Y] = line[k + 1], l = Math.hypot(R - r, Y - y), o = P.length / 3;
    for (let s = 0; s <= seg; s++) { const a = s / seg * Math.PI * 2, c = Math.cos(a), n = Math.sin(a); for (const [q, h] of [[r, y], [R, Y]]) { P.push(q * n, h, q * c); N.push((Y - y) / l * n, -(R - r) / l, (Y - y) / l * c); U.push(s / seg, h); } }
    for (let s = 0; s < seg; s++) { const i = o + s * 2; I.push(i, i + 2, i + 3, i, i + 3, i + 1); }
  }
  return geometry(P, N, U, I);
}

export function createParts({ gl, cam, scene, zones }) {
  /* 畫面送進後製前先壓亮度，和 view.js 的 flat3 同一條式子 */
  const material = look => { const m = new T.MeshStandardMaterial(look); m.onBeforeCompile = s => { s.fragmentShader = s.fragmentShader.replace('#include <opaque_fragment>', `#include <opaque_fragment>\n{vec3 c=clamp(gl_FragColor.rgb,0.,80.);gl_FragColor.rgb=c/(1.+${MODES.day.flat.toFixed(2)}*max(c.r,max(c.g,c.b)));}`); }; m.customProgramCacheKey = () => 'cube'; return m; };
  /* 木頭的顏色存在模型的頂點上，值要平方（見 view.js） */
  const source = Object.values(zones).flatMap(z => z.g.children).find(m => m.userData.mat === 'oak'), { attributes: { color }, index } = source.geometry, first = index.getX(source.geometry.drawRange.start), grain = source.material.color;
  const oak = light => { const m = material({ map: source.material.map, roughness: .6 }); m.color.setRGB(grain.r * color.getX(first) ** 2, grain.g * color.getY(first) ** 2, grain.b * color.getZ(first) ** 2).multiplyScalar(light); return m; };
  const shade = new T.ShaderMaterial({ transparent: true, depthWrite: false, vertexShader: 'varying vec2 q;void main(){q=uv*2.-1.;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: 'varying vec2 q;void main(){vec2 d=max(abs(q)-.42,0.);gl_FragColor=vec4(0.,0.,0.,.5*pow(max(0.,1.-length(d)/.58),2.));}' });
  const mesh = (g, m) => { const o = new T.Mesh(g, m); o.receiveShadow = true; o.renderOrder = 1; return o; };
  /* 一點在畫面上的位置（css 像素）和半徑；在背後就沒有 */
  const v = new T.Vector3();
  function place(x, y, z, size) {
    const w = gl.domElement.clientWidth, h = gl.domElement.clientHeight; cam.updateMatrixWorld(); v.set(x, y, z); const d = v.distanceTo(cam.position); v.applyMatrix4(cam.matrixWorldInverse); if (v.z > -.05) return null;
    v.applyMatrix4(cam.projectionMatrix); return { x: (v.x + 1) / 2 * w, y: (1 - v.y) / 2 * h, r: size / d / Math.tan(cam.fov * Math.PI / 360) * h / 2 };
  }
  /* 真的看得到嗎：同一小塊畫面有它和沒它各畫一次，一樣就是被擋住了 */
  const test = new T.WebGLRenderTarget(48, 48), a = new Uint8Array(48 * 48 * 4), b = new Uint8Array(48 * 48 * 4);
  function sees(node, x, y, s) {
    const snap = to => { gl.setRenderTarget(test); gl.clear(); gl.render(scene, cam); gl.readRenderTargetPixels(test, 0, 0, 48, 48, to); };
    cam.setViewOffset(gl.domElement.clientWidth, gl.domElement.clientHeight, x - s / 2, y - s / 2, s, s); snap(a); node.visible = false; snap(b); node.visible = true; cam.clearViewOffset(); gl.setRenderTarget(null);
    let n = 0; for (let k = 0; k < a.length; k += 4) if (Math.abs(a[k] - b[k]) + Math.abs(a[k + 1] - b[k + 1]) + Math.abs(a[k + 2] - b[k + 2]) > 12) n++; return n >= 12;
  }
  return { material, oak, shade, mesh, place, sees };
}
