/* 藏在家裡的魔術方塊：模型、放進房間、點有沒有點到、找到時跳起來消失。 */
import * as T from '../lib/three.module.min.js?v=5c7e3c9307811666';
import { SIZE, pub } from './parts.js?v=5c7e3c9307811666';

const COLORS = ['#f4f4ef', '#f7cf1d', '#1f9d4c', '#1f5fc4', '#d4282c', '#f07a1a'];

/* 六面各 3×3，轉亂的樣子。一張圖橫排六面 */
function picture() {
  const c = Object.assign(document.createElement('canvas'), { width: 1536, height: 256 }), g = c.getContext('2d'); g.fillStyle = '#17181b'; g.fillRect(0, 0, 1536, 256);
  const mix = [0, 3, 0, 4, 0, 2, 5, 0, 1, 1, 1, 5, 2, 1, 1, 3, 4, 0, 2, 5, 2, 2, 2, 0, 4, 1, 3, 3, 0, 4, 5, 3, 3, 1, 2, 3, 4, 4, 1, 3, 4, 5, 0, 4, 2, 5, 2, 3, 5, 5, 0, 4, 1, 5];
  mix.forEach((v, k) => { const f = Math.floor(k / 9), i = k % 3, j = Math.floor(k % 9 / 3); g.fillStyle = COLORS[v]; g.beginPath(); g.roundRect(f * 256 + 12 + i * 79, 12 + j * 79, 74, 74, 12); g.fill(); });
  const t = new T.Texture(c); t.colorSpace = T.SRGBColorSpace; t.generateMipmaps = true; t.minFilter = T.LinearMipmapLinearFilter; t.anisotropy = 4; t.needsUpdate = true; return t;
}
/* 底面在 y＝0 的方塊 */
function box() {
  const g = new T.BufferGeometry(), P = [], N = [], U = [], I = [], h = SIZE / 2;
  [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]].forEach((n, f) => {
    const u = n[1] ? [1, 0, 0] : [n[2], 0, -n[0]], v = [n[1] * u[2] - n[2] * u[1], n[2] * u[0] - n[0] * u[2], n[0] * u[1] - n[1] * u[0]], o = f * 4;
    for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { P.push(...n.map((q, k) => (q + u[k] * a + v[k] * b) * h + (k === 1 ? h : 0))); N.push(...n); U.push((f + .5 + a * .495) / 6, .5 + b * .5); }
    I.push(o, o + 1, o + 2, o, o + 2, o + 3);
  });
  g.setAttribute('position', new T.BufferAttribute(new Float32Array(P), 3)); g.setAttribute('normal', new T.BufferAttribute(new Float32Array(N), 3)); g.setAttribute('uv', new T.BufferAttribute(new Float32Array(U), 2)); g.setIndex(I); g.computeBoundingSphere(); return g;
}

export function createCubes(view, still, parts) {
  const { gl, cam, scene, zones } = view, map = picture(), shape = box(), floor = new T.PlaneGeometry(SIZE * 1.9, SIZE * 1.9);
  let list = [];

  function clear() { for (const c of list) { c.node.parent?.remove(c.node); c.mesh.material.dispose(); } list = []; }
  function hide(spots) {
    clear(); list = spots.map(spot => {
      const z = zones[pub(spot.room)], node = new T.Group(), mesh = parts.mesh(shape, parts.material({ map, roughness: .38 })), dark = new T.Mesh(floor, parts.shade);
      mesh.material.envMap = z.env.texture; mesh.material.color.setScalar(.35 + .65 * spot.light); if (spot.under) dark.visible = false;
      dark.rotation.x = -Math.PI / 2; dark.position.y = .0025; node.position.set(spot.x, spot.y + (spot.under ? -.001 : .001), spot.z); node.rotation.y = spot.turn; node.add(mesh, dark); z.g.add(node);
      return { spot, node, mesh, dark, found: false, t: 0 };
    });
    return gl.compileAsync(scene, cam);
  }
  const place = c => parts.place(c.spot.x, c.spot.y + SIZE / 2, c.spot.z, SIZE * .8);
  /* 點到哪一個。手指沒那麼準，附近一點也算；但方塊要真的看得到 */
  function pick(x, y, slack) {
    const near = list.filter(c => !c.found).map(c => ({ c, p: place(c) })).filter(({ p }) => p && Math.hypot(p.x - x, p.y - y) < Math.max(p.r, slack)).sort((m, n) => Math.hypot(m.p.x - x, m.p.y - y) - Math.hypot(n.p.x - x, n.p.y - y));
    return near.find(({ c, p }) => parts.sees(c.mesh, p.x, p.y, Math.max(12, p.r * 2.2)))?.c ?? null;
  }
  function take(c) { c.found = true; c.dark.visible = false; if (still) c.node.visible = false; }
  /* 找到的跳出來轉一圈再縮小，小櫃裡的往前跳。回傳還有沒有在動 */
  function step(dt) {
    let busy = false;
    for (const c of list) if (c.found && c.node.visible) { c.t += dt / .75; busy = true; const t = Math.min(1, c.t); c.mesh.position[c.spot.pose === 'door' ? 'z' : 'y'] = (c.spot.under ? -.16 : .16) * Math.sin(t * Math.PI * .6); c.mesh.rotation.y = t * 7; c.mesh.scale.setScalar(t < .3 ? 1 + t : 1.3 * (1 - (t - .3) / .7) + .001); if (t === 1) c.node.visible = false; }
    return busy;
  }
  return { hide, pick, take, step, place, get list() { return list; } };
}
