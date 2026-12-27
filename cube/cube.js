// 魔術方塊的模型和畫圖。座標：x 往右、y 往上、z 往前。
// 狀態是 54 個數字：第 i 格現在是哪一張貼紙；編號順序和 build_manual.py 的 SPOTS 相同，check.mjs 會逐格比對。
const Cube = (() => {
  const FACES = { U: [0, 1, 0], D: [0, -1, 0], F: [0, 0, 1], B: [0, 0, -1], R: [1, 0, 0], L: [-1, 0, 0] };
  // 每一面貼紙的左右、上下方向
  const AXES = {
    F: [[1, 0, 0], [0, 1, 0]], B: [[-1, 0, 0], [0, 1, 0]], R: [[0, 0, -1], [0, 1, 0]],
    L: [[0, 0, 1], [0, 1, 0]], U: [[1, 0, 0], [0, 0, -1]], D: [[1, 0, 0], [0, 0, 1]],
  };
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];

  // ---------- 模型 ----------

  const SPOTS = [];
  for (const [face, n] of Object.entries(FACES)) {
    for (const x of [-1, 0, 1]) for (const y of [-1, 0, 1]) for (const z of [-1, 0, 1]) {
      const p = [x, y, z];
      if (dot(p, n) === 1) SPOTS.push({ p, n, face, kind: Math.abs(x) + Math.abs(y) + Math.abs(z) });   // kind：1 中心、2 邊塊、3 角塊
    }
  }
  const INDEX = new Map(SPOTS.map((s, i) => [s.p.join() + '|' + s.n.join(), i]));
  const spotAt = (p, n) => INDEX.get(p.join() + '|' + n.join());
  // 面對那一面時，由左到右、由上到下的 9 格（頂面：綠色在下；底面：綠色在上）
  const grid = face => [1, 0, -1].flatMap(v => [-1, 0, 1].map(u => spotAt(add(add(FACES[face], AXES[face][0], u), AXES[face][1], v), FACES[face])));
  const SOLVED = SPOTS.map((_, i) => i);

  // 每個動作：從哪一面看順時針、轉哪幾層
  const LAYERS = {
    U: ['U', [1]], D: ['D', [1]], F: ['F', [1]], B: ['B', [1]], R: ['R', [1]], L: ['L', [1]],
    M: ['L', [0]], r: ['R', [0, 1]], f: ['F', [0, 1]], y: ['U', [-1, 0, 1]],
  };
  // 「R」一下、「R'」反方向、「R2」兩下、「R2'」兩下但往反方向（結果和 R2 相同，只有動畫不同）
  function parse(token) {
    const [face, layers] = LAYERS[token[0]];
    const prime = token.endsWith("'");
    return { letter: token[0], axis: FACES[face], layers, prime, half: token[1] === '2', quarters: (token[1] === '2' ? 2 : 1) * (prime ? -1 : 1) };
  }
  const inverse = token => (token.endsWith("'") ? token.slice(0, -1) : token + "'");

  // 從軸的正向看，逆時針轉 90 度
  const quarter = (v, k) => add(cross(k, v), k, dot(k, v));
  const PERMS = {};
  function perm(token) {
    if (!PERMS[token]) {
      const { axis, layers, quarters } = parse(token);
      const from = SPOTS.map((_, i) => i);
      SPOTS.forEach((s, i) => {
        if (!layers.includes(dot(s.p, axis))) return;
        let { p, n } = s;
        for (let k = 0; k < ((4 - quarters) % 4); k++) [p, n] = [quarter(p, axis), quarter(n, axis)];
        from[spotAt(p, n)] = i;
      });
      PERMS[token] = from;
    }
    return PERMS[token];
  }
  const move = (state, token) => perm(token).map(i => state[i]);
  const run = (state, tokens) => tokens.reduce(move, state);

  // 灰色遮罩：這一步要看的才上色
  const MASKS = {
    all: () => true,
    cross: s => s.kind === 1 || (s.kind === 2 && s.p[1] === -1),
    f2l: s => s.kind === 1 || s.p[1] <= 0,
    oll: s => s.kind === 1 || s.p[1] <= 0 || s.face === 'U',
    olle: s => s.kind === 1 || s.p[1] <= 0 || (s.kind === 2 && s.face === 'U'),
    pllc: s => !(s.kind === 2 && s.p[1] === 1 && s.face !== 'U'),
    center: s => s.kind === 1,
    edge: s => s.kind === 2,
    corner: s => s.kind === 3,
  };

  // ---------- 畫圖的小工具 ----------

  const VIEWS = { front: { yaw: 35, pitch: 32 }, left: { yaw: -35, pitch: 32 } };
  const FAR = 13;          // 眼睛離方塊中心多遠，越遠越像平行投影
  const RADIUS = 2.65;     // 轉到一半、角最突出時也不會超出畫面
  const LIGHT = [-0.205, 0.82, 0.533];
  const COLORS = { body: '#15181D', inside: '#343B45', ring: '#E8590C', arrow: '#14213D', whole: '#8E3BC9', swap: '#C2255C', halo: '#FFFFFF' };

  function camera({ yaw, pitch }, cx, cy, size) {
    const a = yaw * Math.PI / 180, b = pitch * Math.PI / 180;
    const right = [Math.cos(a), 0, -Math.sin(a)];
    const toward = [Math.sin(a) * Math.cos(b), Math.sin(b), Math.cos(a) * Math.cos(b)];
    const up = cross(toward, right);
    const eye = toward.map(v => v * FAR);
    const unit = size / (2 * RADIUS);
    return {
      eye, unit, left: Math.sin(a) < 0,
      at(p) {
        const k = unit * FAR / (FAR - dot(p, toward));
        return [cx + dot(p, right) * k, cy - dot(p, up) * k];
      },
      sees: (p, n) => dot(n, add(eye, p, -1)) > 0.02,
    };
  }

  function roundedSquare(half, r, steps = 4) {
    const out = [];
    [[half - r, half - r, 0], [r - half, half - r, 90], [r - half, r - half, 180], [half - r, r - half, 270]].forEach(([x, y, start]) => {
      for (let k = 0; k <= steps; k++) {
        const a = (start + 90 * k / steps) * Math.PI / 180;
        out.push([x + r * Math.cos(a), y + r * Math.sin(a)]);
      }
    });
    return out;
  }
  const outline = shape => SPOTS.map(s => {
    const [u, v] = AXES[s.face], mid = add(s.p, s.n, 0.5);
    return shape.map(([a, b]) => add(add(mid, u, a), v, b));
  });
  const STICKERS = outline(roundedSquare(0.43, 0.12));
  const RINGS = outline(roundedSquare(0.5, 0.16));

  const SHADES = new Map();
  function shade(hex, light) {
    const key = hex + light.toFixed(2);
    if (!SHADES.has(key)) {
      const n = parseInt(hex.slice(1), 16);
      SHADES.set(key, `rgb(${[n >> 16, n >> 8 & 255, n & 255].map(v => Math.round(Math.min(255, v * light))).join()})`);
    }
    return SHADES.get(key);
  }

  function trace(ctx, points, close = true) {
    ctx.beginPath();
    points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    if (close) ctx.closePath();
  }
  function fill(ctx, points, color) { trace(ctx, points); ctx.fillStyle = color; ctx.fill(); }
  function stroke(ctx, points, color, width, close = true) {
    trace(ctx, points, close);
    ctx.strokeStyle = color; ctx.lineWidth = width; ctx.lineJoin = ctx.lineCap = 'round'; ctx.stroke();
  }

  // ---------- 箭頭 ----------

  // 路徑上每一點帶著所在那一面的朝向，轉到背面看不見的部分就不畫
  function straight(a, b, n, steps = 6) {
    return Array.from({ length: steps + 1 }, (_, k) => ({ p: a.map((v, i) => v + (b[i] - v) * k / steps), n }));
  }
  function bend(mid, e1, e2, radius, from = 0, to = 90, steps = 10, flat = null) {
    return Array.from({ length: steps + 1 }, (_, k) => {
      const a = (from + (to - from) * k / steps) * Math.PI / 180;
      const out = add(e1.map(v => v * Math.cos(a)), e2, Math.sin(a));
      return { p: add(mid, out, radius), n: flat ?? out };
    });
  }
  const { U, F, R, L } = FACES;
  // 前面往上、翻到上面往後：R（x=1）、M'（x=0）、L'（x=-1）
  const upOver = x => [...straight([x, -1.3, 1.5], [x, 1, 1.5], F), ...bend([x, 1, 1], F, U, 0.5), ...straight([x, 1.5, 1], [x, 1.5, -1], U)];
  // 繞著一層往左：從右面繞到前面；從左邊看的時候，改畫前面繞到左面
  const around = (y, off, left) => {
    const e = 1.5 + off;
    return left
      ? [...straight([1.35, y, e], [-1, y, e], F), ...bend([-1, y, 1], F, L, 0.5 + off), ...straight([-e, y, 1], [-e, y, -1.1], L)]
      : [...straight([e, y, -1.1], [e, y, 1], R), ...bend([1, y, 1], R, F, 0.5 + off), ...straight([1, y, e], [-1.35, y, e], F)];
  };
  const spinFront = prime => bend([0, 0, 1.5], R, U, 1, prime ? 30 : 150, prime ? 295 : -115, 28, F);
  // 前兩層的中間那層：上面往右、沿右面往下
  const overRight = () => [...straight([-1.3, 1.5, 0], [1, 1.5, 0], U), ...bend([1, 1, 0], U, R, 0.5), ...straight([1.5, 1, 0], [1.5, -1.3, 0], R)];

  function arrowPaths(token, left) {
    const { letter, prime } = parse(token);
    const flip = path => (prime ? path.reverse() : path);
    switch (letter) {
      case 'R': return [flip(upOver(1))];
      case 'r': return [flip(upOver(1)), flip(upOver(0))];
      case 'L': return [flip(upOver(-1).reverse())];
      case 'M': return [flip(upOver(0).reverse())];
      case 'U': return [flip(around(1, 0, left))];
      case 'D': return [flip(around(-1, 0, left).reverse())];
      case 'F': return [spinFront(prime)];
      case 'f': return [spinFront(prime), flip(overRight())];
      case 'y': return [flip(around(0, 0.3, left))];
      default: return [];
    }
  }

  // 從箭尖往回收一段，換成三角形的箭頭
  function headOf(points, width) {
    const long = width * 2.4, wide = width * 2.2, tip = points.at(-1);
    let k = points.length - 1, back = 0;
    while (k > 0 && back < long) { back += Math.hypot(points[k][0] - points[k - 1][0], points[k][1] - points[k - 1][1]); k--; }
    const len = Math.hypot(tip[0] - points[k][0], tip[1] - points[k][1]) || 1;
    const dx = (tip[0] - points[k][0]) / len, dy = (tip[1] - points[k][1]) / len;
    return {
      body: [...points.slice(0, k + 1), [tip[0] - dx * long * 0.85, tip[1] - dy * long * 0.85]],
      tri: [[tip[0] + dx * width * 0.3, tip[1] + dy * width * 0.3],
        [tip[0] - dx * long + dy * wide / 2, tip[1] - dy * long - dx * wide / 2],
        [tip[0] - dx * long - dy * wide / 2, tip[1] - dy * long + dx * wide / 2]],
    };
  }
  function arrow(ctx, points, width, color, { head = true, both = false, two = false } = {}) {
    if (points.length < 2) return;
    const halo = Math.max(1.6, width * 0.62), heads = [];
    let body = points;
    if (both) { const h = headOf([...body].reverse(), width); heads.push(h.tri); body = h.body.reverse(); }
    if (head) { const h = headOf(body, width); heads.push(h.tri); body = h.body; }
    stroke(ctx, body, COLORS.halo, width + halo, false);
    heads.forEach(tri => stroke(ctx, tri, COLORS.halo, halo));
    stroke(ctx, body, color, width, false);
    heads.forEach(tri => fill(ctx, tri, color));
    if (two) {
      const [x, y] = points[points.length >> 1], r = width * 1.55;
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fillStyle = COLORS.halo; ctx.fill(); ctx.strokeStyle = color; ctx.lineWidth = width * 0.28; ctx.stroke();
      ctx.fillStyle = color; ctx.font = `700 ${r * 1.45}px Huninn, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('2', x, y + r * 0.08);
    }
  }

  function moveArrow(ctx, cam, token) {
    const { letter, half } = parse(token);
    for (const path of arrowPaths(token, cam.left)) {
      // 切成看得見的幾段，箭頭畫在最後一段
      const parts = [[]];
      for (const { p, n } of path) {
        if (cam.sees(p, n)) parts.at(-1).push(cam.at(p));
        else if (parts.at(-1).length) parts.push([]);
      }
      const seen = parts.filter(part => part.length > 1);
      seen.forEach((part, i) => arrow(ctx, part, cam.unit * 0.24, letter === 'y' ? COLORS.whole : COLORS.arrow,
        { head: i === seen.length - 1, two: half && i === seen.length - 1 }));
    }
  }

  // 頂面上哪幾塊要換位置：兩塊互換畫一條雙頭箭頭，三塊輪流畫三條往外彎的箭頭
  function swapArrows(ctx, swaps, at, width) {
    for (const [i, j] of swaps) {
      const a = SPOTS[i].p, b = SPOTS[j].p, both = swaps.some(([c, d]) => c === j && d === i);
      if (both && i > j) continue;
      const mid = both ? [(a[0] + b[0]) / 2, (a[2] + b[2]) / 2] : [(a[0] + b[0]) * 0.65, (a[2] + b[2]) * 0.65];
      const path = Array.from({ length: 13 }, (_, k) => {
        const t = both ? k / 12 : (k + 2) / 16, q = 1 - t;
        return at(q * q * a[0] + 2 * q * t * mid[0] + t * t * b[0], q * q * a[2] + 2 * q * t * mid[1] + t * t * b[2]);
      });
      arrow(ctx, path, width, COLORS.swap, { both });
    }
  }

  // ---------- 立體圖 ----------

  // 沿著轉動的軸把方塊切成幾片，一起動的併成一片；每一片都是凸的盒子，由遠到近畫就不會蓋錯
  function slabs(spin) {
    if (!spin) return [{ axis: 1, lo: -1, hi: 1, moving: false }];
    const axis = spin.axis.findIndex(Boolean), out = [];
    for (const c of [-1, 0, 1]) {
      const moving = spin.layers.includes(c * spin.axis[axis]), last = out.at(-1);
      if (last && last.moving === moving) last.hi = c;
      else out.push({ axis, lo: c, hi: c, moving });
    }
    return out;
  }

  /**
   * 畫一顆方塊。
   * state 每格是哪張貼紙；color(貼紙, 格子) 回傳顏色；spin { token, t } 轉到一半（t 0～1）；view { yaw, pitch }；
   * rings 要圈的貼紙（跟著塊走）、marks 要圈的格子（固定位置）、cursor 正在填的那一格；arrow 下一步；tags { 面: 字 }。
   * 回傳看得見的格子和它們的外框，點選時用。
   */
  function draw(ctx, { cx, cy, size, state, color, view, spin = null, rings = [], marks = [], cursor = -1, arrow: next = null, tags = null, shadow = false }) {
    const cam = camera(view, cx, cy, size);
    const turning = spin && { ...parse(spin.token), t: spin.t };
    const angle = turning ? -turning.quarters * Math.PI / 2 * turning.t : 0;
    const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
    const twist = v => { const k = turning.axis, d = dot(k, v); return add(add(v.map(a => a * cos), cross(k, v), sin), k, d * (1 - cos)); };
    const hits = [];

    if (shadow && view.pitch > 5) {
      const [x, y] = cam.at([0, -1.7, 0]), r = cam.unit * 2.35, glow = ctx.createRadialGradient(0, 0, r * 0.5, 0, 0, r);
      glow.addColorStop(0, 'rgba(10, 14, 22, .34)');
      glow.addColorStop(1, 'rgba(10, 14, 22, 0)');
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(1, Math.sin(view.pitch * Math.PI / 180));
      ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fillStyle = glow; ctx.fill();
      ctx.restore();
    }

    const parts = slabs(turning);
    const gap = ({ axis, lo, hi }) => Math.max(lo - 0.5 - cam.eye[axis], cam.eye[axis] - hi - 0.5, 0);
    parts.sort((a, b) => gap(b) - gap(a));
    for (const { axis, lo, hi, moving } of parts) {
      const place = moving ? twist : v => v;
      for (const [face, n] of Object.entries(FACES)) {
        const j = n.findIndex(Boolean), cut = j === axis && (n[j] > 0 ? hi < 1 : lo > -1);
        const range = i => (i === axis ? [lo - 0.5, hi + 0.5] : [-1.5, 1.5]);
        const depth = n[j] > 0 ? range(j)[1] : range(j)[0];
        const normal = place(n);
        const mid = [0, 1, 2].map(i => (i === j ? depth : (range(i)[0] + range(i)[1]) / 2));
        if (!cam.sees(place(mid), normal)) continue;
        const [a, b] = [0, 1, 2].filter(i => i !== j);
        const corners = [[0, 0], [1, 0], [1, 1], [0, 1]].map(([s, t]) => {
          const p = [0, 0, 0]; p[j] = depth; p[a] = range(a)[s]; p[b] = range(b)[t];
          return cam.at(place(p));
        });
        fill(ctx, corners, cut ? COLORS.inside : COLORS.body);
        stroke(ctx, corners, COLORS.body, cam.unit * 0.13);
        if (cut) continue;
        const light = 0.86 + 0.16 * Math.max(0, dot(normal, LIGHT));
        const here = SOLVED.filter(i => SPOTS[i].face === face && SPOTS[i].p[axis] >= lo && SPOTS[i].p[axis] <= hi);
        for (const i of here) {
          const shape = STICKERS[i].map(p => cam.at(place(p)));
          fill(ctx, shape, shade(color(state[i], i), light));
          hits.push({ spot: i, shape });
          if (tags?.[face] && SPOTS[i].kind === 1) {
            const [x, y] = cam.at(place(add(SPOTS[i].p, n, 0.5)));
            ctx.beginPath(); ctx.arc(x, y, cam.unit * 0.46, 0, Math.PI * 2); ctx.fillStyle = COLORS.halo; ctx.fill();
            ctx.fillStyle = COLORS.arrow; ctx.font = `${cam.unit * 0.6}px Huninn, "Noto Sans TC", sans-serif`;
            ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(tags[face], x, y + cam.unit * 0.03);
          }
        }
        for (const i of here) {
          if (!rings.includes(state[i]) && !marks.includes(i) && cursor !== i) continue;
          const ring = RINGS[i].map(p => cam.at(place(p)));
          stroke(ctx, ring, COLORS.halo, cam.unit * 0.22);
          stroke(ctx, ring, cursor === i ? COLORS.whole : COLORS.ring, cam.unit * 0.12);
        }
      }
    }

    if (next && !spin) moveArrow(ctx, cam, next);
    return hits;
  }

  // 從正上方看上層：中間 3×3 是頂面，四邊細條是上層的側面，圖的下方是前面
  function drawTop(ctx, { cx, cy, size, state, color, swaps = [] }) {
    const s = size / 4.2, band = 0.32 * s;
    const box = (x, y, w, h, r, c) => { ctx.beginPath(); ctx.roundRect(x, y, w, h, r); ctx.fillStyle = c; ctx.fill(); };
    const paint = i => shade(color(state[i], i), 1);
    box(cx - 1.55 * s, cy - 1.55 * s, 3.1 * s, 3.1 * s, 0.22 * s, COLORS.body);
    SPOTS.forEach(({ p: [x, y, z], face }, i) => {
      if (y !== 1) return;
      const px = cx + x * s, py = cy + z * s, h = 0.43 * s;
      if (face === 'U') box(px - h, py - h, 2 * h, 2 * h, 0.16 * s, paint(i));
      if (face === 'F') box(px - h, cy + 1.62 * s, 2 * h, band, band * 0.35, paint(i));
      if (face === 'B') box(px - h, cy - 1.62 * s - band, 2 * h, band, band * 0.35, paint(i));
      if (face === 'L') box(cx - 1.62 * s - band, py - h, band, 2 * h, band * 0.35, paint(i));
      if (face === 'R') box(cx + 1.62 * s, py - h, band, 2 * h, band * 0.35, paint(i));
    });
    swapArrows(ctx, swaps, (x, z) => [cx + x * s, cy + z * s], s * 0.17);
  }

  // 點在哪一格（後畫的在上面）
  function pick(hits, x, y) {
    for (let k = hits.length - 1; k >= 0; k--) {
      const s = hits[k].shape;
      let inside = false;
      for (let i = 0, j = s.length - 1; i < s.length; j = i++) {
        if ((s[i][1] > y) !== (s[j][1] > y) && x < (s[j][0] - s[i][0]) * (y - s[i][1]) / (s[j][1] - s[i][1]) + s[i][0]) inside = !inside;
      }
      if (inside) return hits[k].spot;
    }
    return -1;
  }

  return { FACES, SPOTS, SOLVED, MASKS, VIEWS, spotAt, grid, inverse, move, run, draw, drawTop, pick };
})();
