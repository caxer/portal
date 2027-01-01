/* 遊戲加進家裡的東西：牆上的木盒、可以開門的小櫃、可以推倒的罩子。每局都全部在，裡面不一定有方塊。 */
import * as T from '../lib/three.module.min.js?v=015f44e6cf60b1d2';
import { BOX, COVER, CUPBOARD } from './game.js?v=015f44e6cf60b1d2';
import { SIZE, boards, lathe, pub } from './parts.js?v=015f44e6cf60b1d2';

const REACH = 2.5, OPEN = 1.9, { r: R, h: H } = COVER;
/* 罩子的樣子：倒扣的花盆、圓盒。輪廓、倒下後躺平的角度 */
const SHAPES = [
  { line: [[R - .008, 0], [R, 0], [R, .036], [R - .007, .036], [.062, H], [0, H], [0, H - .007], [.056, H - .007], [R - .015, .03], [R - .008, 0]], lie: Math.PI / 2 + Math.atan((R - .062) / H), colors: ['#cb8f70', '#e2d3bb'] },
  { line: [[R - .007, 0], [R - .003, 0], [R - .003, H - .05], [R, H - .05], [R, H], [0, H], [0, H - .006], [R - .007, H - .006], [R - .007, 0]], lie: Math.PI / 2, colors: ['#b3c1ae', '#dcab9b', '#ebe0cd'] },
];

export function createProps(parts, zones, spots, still) {
  const { material, oak, shade, mesh, place, sees } = parts, mats = [], list = [];
  const add = (s, node) => { node.position.set(s.x, s.y, s.z); zones[pub(s.room)].g.add(node); }, own = (s, m) => { mats.push({ m, z: zones[pub(s.room)] }); return m; };
  const hang = (node, w, h, y, z) => { const dark = new T.Mesh(new T.PlaneGeometry(w * 1.9, h * 1.6), shade); dark.position.set(0, y, z + .003); node.add(dark); };
  {
    const { w, d, t, lip } = BOX, h = SIZE + lip, W = w / 2, D = d / 2, g = boards([[-W - t, -t, -D - t, W + t, 0, D + t], [-W - t, 0, -D - t, W + t, h, -D], [-W - t, 0, D, W + t, h, D + t], [-W - t, 0, -D, -W, h, D], [W, 0, -D, W + t, h, D]]);
    for (const s of spots.filter(s => s.pose === 'high')) { const node = mesh(g, own(s, oak(.75 + .25 * s.light))); node.rotation.y = s.turn; hang(node, w, w, SIZE * .3, -D - t); add(s, node); }
  }
  {
    const { w, h, d, t } = CUPBOARD, W = w / 2, D = d / 2, F = D - t, top = h - t;
    const body = boards([[-W, -t, -D, W, 0, F], [-W, top - t, -D, W, top, F], [-W, 0, -D, -W + t, top - t, F], [W - t, 0, -D, W, top - t, F], [-W + t, 0, -D, W - t, top - t, -D + .006]]), leaf = boards([[.001, -t, .001, w - .001, top, t]]), knob = lathe([[.006, 0], [.006, .012], [.012, .016], [.012, .024], [0, .026]], 20);
    for (const s of spots.filter(s => s.pose === 'door')) {
      const node = new T.Group(), hinge = new T.Group(), q = .75 + .25 * s.light, pull = mesh(knob, own(s, material({ color: '#b08a4e', roughness: .35, metalness: .6 })));
      hinge.position.set(-W, 0, F); pull.position.set(w - .03, h / 2 - t, t); pull.rotation.x = Math.PI / 2; hinge.add(mesh(leaf, own(s, oak(q))), pull); node.add(mesh(body, own(s, oak(q * .72))), hinge); hang(node, w, h, h / 2 - t, -D); node.rotation.y = s.turn; add(s, node);
      list.push({ s, node, moving: hinge, x: s.x, y: s.y + h / 2 - t, z: s.z, size: W, time: .5, set: k => { hinge.rotation.y = -OPEN * k * k * (3 - 2 * k); } });
    }
  }
  spots.filter(s => s.pose === 'knock').forEach((s, i) => {
    const look = SHAPES[i % 2], node = new T.Group(), edge = new T.Group(), dark = new T.Mesh(new T.PlaneGeometry(1, 1), shade), m = own(s, material({ color: look.colors[(i >> 1) % look.colors.length], roughness: .75 })), cover = mesh(look.shape ??= lathe(look.line), m); m.color.multiplyScalar(.5 + .5 * s.light);
    edge.position.z = R; cover.position.z = -R; edge.add(cover); dark.rotation.x = -Math.PI / 2; dark.position.y = .002; node.add(edge, dark); node.rotation.y = s.fall; add(s, node);
    /* 越倒越快，落地彈一下；影子跟著移過去 */
    list.push({ s, node, moving: edge, x: s.x, y: s.y + H / 2, z: s.z, size: R, time: .8, set: k => { const a = k < .55 ? (k / .55) ** 2 : 1 - .07 * Math.sin((k - .55) / .45 * Math.PI); edge.rotation.x = look.lie * a; dark.position.z = (R + H / 2) * a; dark.scale.set(R * 3.4, R * 3.4 * (1 + .05 * a), 1); } });
  });
  return {
    list,
    reset() { for (const { m, z } of mats) m.envMap = z.env.texture; /* 反射要等每間都算好才有 */ for (const p of list) { p.used = false; p.k = 0; p.set(0); } },
    /* 點到哪一個還沒動過的 */
    pick(x, y) {
      const near = list.filter(p => !p.used).map(p => ({ p, at: place(p.x, p.y, p.z, p.size) })).filter(({ at }) => at && Math.hypot(at.x - x, at.y - y) < Math.max(at.r * 1.15, 14)).sort((a, b) => Math.hypot(a.at.x - x, a.at.y - y) - Math.hypot(b.at.x - x, b.at.y - y));
      return near.find(({ p, at }) => sees(p.node, at.x, at.y, Math.max(12, at.r * 2)))?.p ?? null;
    },
    reach: (p, me) => Math.hypot(p.x - me.x, p.z - me.z) < REACH,
    use(p) { p.used = true; },
    step(dt) { let busy = false; for (const p of list) if (p.used && p.k < 1) { p.k = still ? 1 : Math.min(1, p.k + dt / p.time); p.set(p.k); busy = true; } return busy; },
  };
}
