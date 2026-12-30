// 看懂鏡頭畫面：look 在一張畫面裡找出「一個角對著鏡頭」的方塊、讀出三面 27 格的顏色；solve 把兩次看到的六面拼成一顆轉得出來的方塊。
// 只做計算，不碰鏡頭和畫面，所以能直接拿照片測。全部在這台裝置上算。
const Vision = (() => {
  // ---------- 顏色均勻的小塊 ----------
  // 每一格是一小塊顏色均勻的地方，斜著看是平行四邊形

  // 一秒要看十幾張，工作用的陣列留著重複用
  let desk = null;
  function room(size) {
    if (desk?.size !== size) desk = { size, row: new Uint16Array(size * 3), soft: new Uint8Array(size * 3), slope: new Uint8Array(size), seen: new Uint8Array(size), stack: new Int32Array(size) };
    return desk;
  }

  // 每點和周圍 8 點平均，去掉雜訊；一點四個數字變三個
  function smooth({ data, width: w, height: h }) {
    const { row, soft: out } = room(w * h);
    for (let y = 0, b = 0; y < h; y++) for (let x = 0; x < w; x++, b++) {
      const a = (x ? b - 1 : b) * 4, c = (x < w - 1 ? b + 1 : b) * 4;
      for (let k = 0; k < 3; k++) row[b * 3 + k] = data[a + k] + data[b * 4 + k] + data[c + k];
    }
    for (let y = 0, b = 0; y < h; y++) for (let x = 0; x < w * 3; x++, b++) {
      out[b] = (row[y ? b - w * 3 : b] + row[b] + row[y < h - 1 ? b + w * 3 : b]) / 9;
    }
    return out;
  }
  // 每點的顏色變化有多大；最外圈當成很大，小塊不會連到畫面外
  function slopes(s, w, h) {
    const out = room(w * h).slope.fill(255), r = w * 3;
    for (let y = 1; y < h - 1; y++) for (let x = 1, i = y * w + 1, j = i * 3; x < w - 1; x++, i++, j += 3) {
      let most = 0;
      for (let k = j; k < j + 3; k++) most = Math.max(most, Math.abs(s[k + 3] - s[k - 3]), Math.abs(s[k + r] - s[k - r]));
      out[i] = most;
    }
    return out;
  }
  // 變化小於 limit 的點連成一塊，留下大小合適、實心的。shape 記形狀：兩條邊的向量是 u、v 時就是 [uₓ²+vₓ², uᵧ²+vᵧ², uₓuᵧ+vₓvᵧ]
  function patches(s, g, w, h, limit) {
    const { seen, stack } = room(w * h), steps = [-1, 1, -w, w], out = [];
    seen.fill(0);
    for (let from = 0; from < g.length; from++) {
      if (seen[from] || g[from] > limit) continue;
      let top = 1, n = 0, sx = 0, sy = 0, xx = 0, yy = 0, xy = 0, red = 0, green = 0, blue = 0;
      stack[0] = from;
      seen[from] = 1;
      while (top) {
        const i = stack[--top], x = i % w, y = (i - x) / w;
        n++; sx += x; sy += y; xx += x * x; yy += y * y; xy += x * y;
        red += s[i * 3]; green += s[i * 3 + 1]; blue += s[i * 3 + 2];
        for (const step of steps) if (!seen[i + step] && g[i + step] <= limit) { seen[i + step] = 1; stack[top++] = i + step; }
      }
      if (n < 20 || n > w * h / 12 || Math.max(red, green, blue) < 18 * n) continue;      // 太小、太大、全黑
      const x = sx / n, y = sy / n, a = xx / n - x * x, b = yy / n - y * y, c = xy / n - x * y;
      const off = Math.sqrt((a - b) ** 2 / 4 + c * c), long = (a + b) / 2 + off, short = (a + b) / 2 - off;
      const solid = n / (12 * Math.sqrt(long * short));                                   // 實心的平行四邊形是 1
      if (!(solid > 0.76 && solid < 1.25) || short < long * 0.02) continue;
      // 邊緣變化大，被少算了一圈，補回來
      const [wide, thin] = [long, short].map(v => (Math.sqrt(v * 12) + 2.5) ** 2), half = off && (wide - thin) / 2 / off;
      out.push({ x, y, n, shape: [(wide + thin + (a - b) * half) / 2, (wide + thin - (a - b) * half) / 2, c * half] });
    }
    return out;
  }
  // 光線和方塊不同，格子之間的線有深有淺，幾種標準都試；同一個地方只留一塊
  function blobs(s, w, h) {
    const g = slopes(s, w, h), list = [];
    for (const limit of [32, 18, 10, 6]) for (const p of patches(s, g, w, h, limit)) {
      if (!list.some(q => (p.x - q.x) ** 2 + (p.y - q.y) ** 2 < Math.min(p.n, q.n) * 0.12)) list.push(p);
    }
    return list;
  }

  const area = ([a, b, c]) => a * b - c * c;
  // 兩個形狀差多少：size 是面積的比，lean 是歪的樣子，一樣是 4，差越多越大
  function compare(s, t) {
    const size = Math.sqrt(area(s) / area(t)), sum = (s[0] * t[1] + s[1] * t[0] - 2 * s[2] * t[2]) / area(t);
    return { size, lean: (sum / size) ** 2 };
  }
  // 解聯立方程式 m·x = right，right 的每一列可以有好幾個數；解不出來就是 null
  function gauss(m, right) {
    const n = m.length;
    for (let i = 0; i < n; i++) {
      let top = i;
      for (let j = i + 1; j < n; j++) if (Math.abs(m[j][i]) > Math.abs(m[top][i])) top = j;
      if (!(Math.abs(m[top][i]) > 1e-9)) return null;
      [m[i], m[top], right[i], right[top]] = [m[top], m[i], right[top], right[i]];
      for (let j = 0; j < n; j++) {
        if (i === j) continue;
        const k = m[j][i] / m[i][i];
        for (let c = i; c < n; c++) m[j][c] -= k * m[i][c];
        right[j] = right[j].map((v, c) => v - k * right[i][c]);
      }
    }
    return right.map((row, i) => row.map(v => v / m[i][i]));
  }

  // ---------- 排成 3×3 的一面 ----------
  // 格子的位置寫成 o + p·u + q·v：o 是中心那一格，u、v 是到隔壁一格的向量

  // 小塊落在哪一格（p、q 是 -2～2，超過 1 就是這一面外面），每格留最準的一塊
  function settle(list, { o, u, v }) {
    const full = u[0] * v[1] - u[1] * v[0], cell = [u[0] ** 2 + v[0] ** 2, u[1] ** 2 + v[1] ** 2, u[0] * u[1] + v[0] * v[1]], best = new Map();
    for (const { x, y, shape } of list) {
      const a = ((x - o[0]) * v[1] - (y - o[1]) * v[0]) / full, b = (u[0] * (y - o[1]) - u[1] * (x - o[0])) / full;
      const p = Math.round(a), q = Math.round(b), off = Math.hypot(a - p, b - q), key = p * 10 + q;
      if (Math.abs(p) > 2 || Math.abs(q) > 2 || off > 0.22 || best.get(key)?.off <= off) continue;
      const { size, lean } = compare(shape, cell);
      if (size > 0.35 && size < 1.3 && lean < 5) best.set(key, { p, q, off, x, y });
    }
    return [...best.values()];
  }
  // 最小平方法求 o、u、v
  function fit(points) {
    const m = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], right = [[0, 0], [0, 0], [0, 0]];
    for (const { p, q, x, y } of points) [1, p, q].forEach((a, i) => { [1, p, q].forEach((b, j) => { m[i][j] += a * b; }); right[i][0] += a * x; right[i][1] += a * y; });
    const found = gauss(m, right);
    return found && { o: found[0], u: found[1], v: found[2] };
  }
  const tidy = list => list.reduce((sum, { off }) => sum + 1 - off * 1.5, 0);
  // 從相鄰的兩塊開始，把 3×3 的範圍套到最多塊的地方，再重新對準
  function grow(list, start) {
    let grid = start, found = null;
    for (let round = 0; round < 3; round++) {
      const all = settle(list, grid);
      let best = null;
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
        const inside = all.filter(({ p, q }) => Math.abs(p - a) < 2 && Math.abs(q - b) < 2), score = tidy(inside);
        if (!best || score > best.score) best = { a, b, inside, score };
      }
      grid = best.inside.length > 3 && fit(best.inside.map(({ p, q, x, y }) => ({ p: p - best.a, q: q - best.b, x, y })));
      if (!grid) break;
      const inside = settle(list, grid).filter(({ p, q }) => Math.abs(p) < 2 && Math.abs(q) < 2);
      found = { ...grid, inside, tidy: tidy(inside) };
    }
    return found;
  }
  // 所有排得成 3×3 的面，最整齊的在前面。兩塊形狀一樣、距離和大小相稱就當成隔壁：
  // 知道一條邊 u 和一格的形狀，就算得出另一條邊 v
  function sides(list) {
    const all = [];
    for (const a of list) for (const b of list) {
      const x = b.x - a.x, y = b.y - a.y;
      if (x < 0 || !x && y <= 0 || x * x + y * y > 9 * (a.shape[0] + a.shape[1])) continue;
      const { size, lean } = compare(a.shape, b.shape);
      if (size < 0.6 || size > 1.6 || lean > 4.8) continue;
      const m = a.shape.map((v, k) => (v + b.shape[k]) / 2), wide = (x * x * m[1] + y * y * m[0] - 2 * x * y * m[2]) / area(m);      // 一格（連黑線）比小塊大幾倍
      if (wide < 0.92 || wide > 2.1) continue;
      const p = Math.max(0, m[0] * wide - x * x), q = Math.max(0, m[1] * wide - y * y), r = m[2] * wide - x * y;
      const v = p > q ? [Math.sqrt(p), r / Math.sqrt(p)] : [r / Math.sqrt(q), Math.sqrt(q)];
      if (!(Math.hypot(...v) > 4)) continue;
      const found = grow(list, { o: [a.x, a.y], u: [x, y], v });
      if (!found || found.inside.length < 5) continue;
      found.pitch = Math.sqrt(Math.abs(found.u[0] * found.v[1] - found.u[1] * found.v[0]));
      const twin = all.findIndex(({ o, pitch }) => Math.hypot(o[0] - found.o[0], o[1] - found.o[1]) < pitch * 0.25 && Math.abs(found.pitch / pitch - 1) < 0.15);
      if (twin < 0) all.push(found); else if (found.tidy > all[twin].tidy) all[twin] = found;
    }
    return all.sort((a, b) => b.tidy - a.tidy);
  }

  // ---------- 整顆方塊的位置 ----------
  // 長度以一格為 1。t 是最靠近鏡頭的那個角，e 是從那個角出去的三條邊（畫面上順時針），c 是畫面中心，f 是焦距。
  // 看得到的三面：第 k 面在第 k 條邊和下一條邊之間

  const FOCUS = 1.35;                    // 手機和筆電的鏡頭，焦距大約是短邊的這麼多倍；差一點沒關係
  const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const unit = a => a.map(v => v / Math.hypot(...a));
  const next = k => (k + 1) % 3;
  // 三條邊各走多遠 → 空間裡的位置、畫面上的位置
  const place = ({ t, e }, p) => add(add(add(t, e[0], p[0]), e[1], p[1]), e[2], p[2]);
  const project = (pose, p) => { const [x, y, z] = place(pose, p); return [pose.c[0] + pose.f * x / z, pose.c[1] + pose.f * y / z]; };
  // 第 k 面上，沿著兩條邊各走 a、b
  const on = (k, a, b) => { const p = [0, 0, 0]; p[k] = a; p[next(k)] = b; return p; };
  // 27 格：每一面九格，從近的那個角數出去，先沿著第 k 條邊
  const CELLS = [0, 1, 2].flatMap(k => Array.from({ length: 9 }, (_, n) => ({ k, a: n % 3 + 0.5, b: Math.floor(n / 3) + 0.5 })));
  // 三條邊互相垂直、長度是 1
  const straight = pose => { const x = unit(pose.e[0]), z = unit(cross(x, pose.e[1])); return { ...pose, e: [x, cross(z, x), z] }; };

  // 用對上的格子算位置（高斯牛頓法），每一步轉一點、移一點；近大遠小也算進去
  function aim(pose, points, rounds) {
    for (let round = 0; round < rounds; round++) {
      const m = Array.from({ length: 6 }, () => Array(6).fill(0)), right = Array.from({ length: 6 }, () => [0]);
      for (const { p, x, y } of points) {
        const at = place(pose, p), [a, b, c] = add(at, pose.t, -1), z = 1 / at[2], k = pose.f * z, px = k * at[0], py = k * at[1];
        for (const [row, miss] of [
          [[-px * z * b, k * c + px * z * a, -k * b, k, 0, -px * z], x - pose.c[0] - px],
          [[-k * c - py * z * b, py * z * a, k * a, 0, k, -py * z], y - pose.c[1] - py],
        ]) for (let i = 0; i < 6; i++) { right[i][0] += row[i] * miss; for (let j = 0; j < 6; j++) m[i][j] += row[i] * row[j]; }
      }
      m.forEach((row, i) => { row[i] *= 1.0005; });
      const step = gauss(m, right)?.flat();
      if (!step) return null;
      const spin = step.slice(0, 3);
      pose = straight({ ...pose, t: add(pose.t, step.slice(3)), e: pose.e.map(e => add(e, cross(spin, e))) });
      if (!(pose.t[2] > 1.2)) return null;
    }
    return pose;
  }
  // 一面的格線 → 整顆的位置。近的那個角，兩條邊在畫面上一定夾鈍角，所以四個角裡有兩個可能（side 是 1 或 -1）。
  // 三條邊在畫面上的樣子當成複數 a、b、d，平方加起來是 0，知道兩條就算得出第三條
  function stand({ o, u, v, inside }, side, f, c) {
    const flip = u[0] * v[0] + u[1] * v[1] < 0 ? -1 : 1;
    let a = u.map(x => -x * side), b = v.map(x => x * flip * side), points = inside.map(({ p, q, x, y }) => ({ p: [1.5 - side * p, 1.5 + side * flip * q, 0], x, y }));
    if (a[0] * b[1] < a[1] * b[0]) { [a, b] = [b, a]; points = points.map(({ p, x, y }) => ({ p: [p[1], p[0], 0], x, y })); }
    const re = a[1] ** 2 - a[0] ** 2 + b[1] ** 2 - b[0] ** 2, im = -2 * (a[0] * a[1] + b[0] * b[1]), long = Math.sqrt(Math.hypot(re, im)), way = Math.atan2(im, re) / 2;
    let d = [long * Math.cos(way), long * Math.sin(way)];
    if (d[0] * (a[0] + b[0]) + d[1] * (a[1] + b[1]) > 0) d = d.map(x => -x);
    const scale = Math.sqrt((Math.hypot(...a) ** 2 + Math.hypot(...b) ** 2 + long ** 2) / 2), z = f / scale;
    const pose = straight({ f, c, t: null, e: [a, b, d].map(([x, y]) => [x / scale, y / scale, Math.sqrt(Math.max(0, 1 - (x * x + y * y) / scale ** 2))]) });
    pose.t = add(add([(o[0] - c[0]) / scale, (o[1] - c[1]) / scale, z], pose.e[0], -1.5), pose.e[1], -1.5);
    return aim(pose, points, 5);
  }
  // 27 格各自對到哪一塊；loose 是可以差幾格
  function match(list, pose, loose) {
    return CELLS.flatMap(({ k, a, b }, n) => {
      const p = on(k, a, b), o = project(pose, p), [u, v] = [on(k, a + 0.5, b), on(k, a, b + 0.5)].map(q => project(pose, q).map((x, i) => (x - o[i]) * 2));
      const full = u[0] * v[1] - u[1] * v[0], cell = [u[0] ** 2 + v[0] ** 2, u[1] ** 2 + v[1] ** 2, u[0] * u[1] + v[0] * v[1]];
      let best = null;
      for (const { x, y, shape } of list) {
        const off = Math.hypot((x - o[0]) * v[1] - (y - o[1]) * v[0], u[0] * (y - o[1]) - u[1] * (x - o[0])) / Math.abs(full);
        if (off > (best?.off ?? loose)) continue;
        const { size, lean } = compare(shape, cell);
        if (size > 0.35 && size < 1.25 && lean < 5.2) best = { n, k, p, off, x, y };
      }
      return best ? [best] : [];
    });
  }
  // 每一面都試著推出整顆，用對得上最多格的那一個
  function find(list, w, h) {
    const f = FOCUS * Math.min(w, h), c = [w / 2, h / 2];
    let best = null;
    for (const grid of sides(list).slice(0, 16)) for (const side of [1, -1]) {
      let pose = stand(grid, side, f, c);
      for (const loose of [0.36, 0.3, 0.3]) {
        const hits = pose ? match(list, pose, loose) : [];
        pose = hits.length < 5 ? null : aim(pose, hits, 2);
      }
      if (!pose) continue;
      const hits = match(list, pose, 0.3), score = tidy(hits);
      if (score > (best?.score ?? 0)) best = { pose, hits, score };
    }
    return best;
  }

  // ---------- 讀顏色 ----------

  // 27 格的顏色，at 把格子的位置變成畫面上的位置；shift 是找到的小塊離那裡多遠，哪一層沒轉齊也讀得準。
  // 只取每格中間一塊；反光會讓顏色變淡，所以取比較不淡的那一半。中心那格常印著商標，改看四周。跑出畫面的格子是 null
  function sample(s, w, h, at, shift = []) {
    return CELLS.map(({ k, a, b }, n) => {
      const dots = [], [dx, dy] = shift[n] ?? [0, 0];
      for (let j = -3; j <= 3; j++) for (let i = -3; i <= 3; i++) {
        if (a === 1.5 && b === 1.5 && Math.abs(i) < 3 && Math.abs(j) < 3) continue;
        const p = at(on(k, a + i / 11, b + j / 11)), x = Math.round(p[0] + dx), y = Math.round(p[1] + dy);
        if (x < 0 || y < 0 || x >= w || y >= h) return null;
        dots.push(s.subarray((y * w + x) * 3, (y * w + x) * 3 + 3));
      }
      dots.sort((x, y) => Math.min(...x) - Math.min(...y));
      const some = dots.slice(dots.length * 0.2, dots.length * 0.55);
      return [0, 1, 2].map(i => some.reduce((sum, dot) => sum + dot[i], 0) / some.length);
    });
  }

  /**
   * 找畫面裡的方塊，找不到就是 null。給 { data, width, height }（RGBA），短邊 320 點左右就夠；before 是上一張的結果，三面照同樣的順序排。
   * 回傳 { at, cells, clear, hint }：at([a, b, c]) 是從近的那個角沿三條邊各走幾格、在畫面上的位置；cells 是 27 格的 [r, g, b]
   * （第 0 面九格、第 1 面、第 2 面，順時針），clear 是每一格有沒有看清楚；hint 是還不能收下的原因：far 太遠、
   * near 有一部分在畫面外、turn 還沒看到三面、part 有幾格看不清楚，空字串就是看清楚了。
   */
  function look(image, before) {
    const { width: w, height: h } = image, s = smooth(image), found = find(blobs(s, w, h), w, h);
    if (!found) return null;
    const { hits, pose } = found, each = [0, 1, 2].map(k => hits.filter(hit => hit.k === k).length);
    // 每一面有多正對鏡頭：正對是 1，剛好看不到是 0
    const faced = [0, 1, 2].map(k => { const middle = place(pose, on(k, 1.5, 1.5)); return dot(pose.e[next(next(k))], middle) / Math.hypot(...middle); });
    if (hits.length < 11 || each.filter(n => n > 2).length < 2) return each.some(n => n > 7) ? { at: null, cells: null, clear: null, hint: 'turn' } : null;       // 只看到一面
    // 從哪一條邊開始數：和上一張一樣；沒有上一張就讓第 0 面在上面
    const goal = before?.at?.([3, 0, 0]) ?? add(project(pose, [0, 0, 0]), [-1e4, -5e3, 0]);
    const far = [0, 1, 2].map(k => project(pose, [0, 1, 2].map(i => (i === k ? 3 : 0)))).map(([x, y]) => Math.hypot(x - goal[0], y - goal[1])), first = far.indexOf(Math.min(...far));
    const turned = { ...pose, e: [0, 1, 2].map(k => pose.e[(k + first) % 3]) }, at = p => project(turned, p), shift = [];
    for (const { n, p, x, y } of hits) shift[(n + 27 - first * 9) % 27] = add([x, y, 0], [...project(pose, p), 0], -1);
    const cells = sample(s, w, h, at, shift), clear = CELLS.map((_, n) => !!(shift[n] && cells[n]));
    const out = [[0, 0, 0], [3, 0, 0], [3, 3, 0], [0, 3, 0], [0, 3, 3], [0, 0, 3], [3, 0, 3]].map(at).some(([x, y]) => x < 0 || y < 0 || x > w || y > h);
    const hint = out ? 'near' : pose.f / place(pose, [1.5, 1.5, 1.5])[2] < 17 ? 'far' : Math.min(...faced) < 0.22 ? 'turn' : hits.length < 24 ? 'part' : '';
    return { at, cells, clear, hint };
  }

  // 沒找到方塊時，畫面中間的框：一個角正對鏡頭，一條邊往下
  function guide(w, h) {
    const f = FOCUS * Math.min(w, h), e = [210, 330, 90].map(a => [Math.sqrt(2 / 3) * Math.cos(a * Math.PI / 180), Math.sqrt(2 / 3) * Math.sin(a * Math.PI / 180), Math.sqrt(1 / 3)]);
    const pose = { f, c: [w / 2, h / 2], e, t: [0, 0, FOCUS * 3 * Math.SQRT2 / 0.62 - 1.5 * Math.sqrt(3)] };
    return p => project(pose, p);
  }
  // 照指定的位置讀，自己按「拍這三面」時用
  const read = (image, at) => sample(smooth(image), image.width, image.height, at);

  // ---------- 顏色 ----------

  // 顏色除以最亮的那個數字，整格變亮變暗都不影響前兩個數字（偏紅或綠、偏黃或藍），第三個是亮度
  const tint = ([r, g, b]) => { const m = Math.max(r, g, b) + 4; return [(r - g) / m, ((r + g) / 2 - b) / m, Math.log(m / 259)]; };
  // 一格和一種顏色差多少。反光會讓顏色變淡，所以濃淡差一點沒關係，色相差一點就算很多；亮度只當參考
  function gap([a, b, l], [c, d, m]) {
    const x = a - c, y = b - d, full = Math.hypot(c, d), dark = ((l - m) / 0.18) ** 2, light = dark / (1 + dark / 6);
    if (full < 0.08) return (x * x + y * y) / 0.05 ** 2 + light;
    return ((x * d - y * c) / full / 0.033) ** 2 + ((x * c + y * d) / full / 0.13) ** 2 + light;
  }
  const middle = list => { const a = list.slice().sort((x, y) => x - y), n = a.length; return (a[(n - 1) >> 1] + a[n >> 1]) / 2; };

  // 每一堆剛好 size 格時，總差最小的分法：一格一格放，滿了就請已經放好的換到別堆，走最省的路
  function share(cost, size) {
    const n = cost[0].length, label = [], count = Array(n).fill(0), all = [...Array(n).keys()];
    cost.forEach((row, i) => {
      const sum = row.slice(), from = Array(n);
      for (let round = 1; round < n; round++) for (let k = 0; k < i; k++) for (const c of all) {
        const more = sum[label[k]] + cost[k][c] - cost[k][label[k]];
        if (more < sum[c] - 1e-9) { sum[c] = more; from[c] = k; }
      }
      let c = all.filter(k => count[k] < size).reduce((a, b) => (sum[b] < sum[a] ? b : a));
      count[c]++;
      while (from[c] !== undefined) { const k = from[c], old = label[k]; label[k] = c; c = old; }
      label[i] = c;
    });
    return label;
  }

  // ---------- 六面拼成一顆 ----------
  // 第一次看到一個角的三面，第二次看到對面那個角的三面。不用管是哪個角、怎麼轉：真的方塊只有 72 種擺法，
  // 每一種都知道每一格在哪裡，再找「轉得出來的方塊」裡和看到的顏色差最少的那一顆，看錯或被手指擋住的幾格就跟著改對了。

  const NAMES = 'UDFBRL', FACE = [0, 1, 2, 3, 4, 5], { SPOTS } = Cube;
  // 白色當原點時，六種顏色大概在 tint 的哪裡；只用來認出哪一堆是哪一色
  const USUAL = [[0.09, 0.72, 0], [0, 0, 0.06], [-0.68, -0.04, -0.45], [-0.3, -0.72, -0.4], [0.5, 0.62, 0], [0.8, 0.42, -0.25]];
  const COLOR = SPOTS.map(({ face }) => NAMES.indexOf(face));
  const CORNERS = Coach.PIECES.filter(spots => spots.length === 3), EDGES = Coach.PIECES.filter(spots => spots.length === 2);
  // 從一個角 [±1, ±1, ±1] 看出去，照 CELLS 的順序是哪 27 格；first 是從哪一條邊開始數
  function seenFrom(corner, first) {
    const order = corner[0] * corner[1] * corner[2] < 0 ? [0, 1, 2] : [0, 2, 1], axis = [0, 1, 2].map(k => order[(k + first) % 3]);      // 三條邊看起來要是順時針
    return CELLS.map(({ k, a, b }) => {
      const p = corner.slice(), n = [0, 0, 0], side = axis[next(next(k))];
      p[axis[k]] *= 1.5 - a;
      p[axis[next(k)]] *= 1.5 - b;
      n[side] = corner[side];
      return SPOTS.findIndex(spot => spot.p.every((v, i) => v === p[i]) && spot.n.every((v, i) => v === n[i]));
    });
  }
  const WAYS = [1, -1].flatMap(x => [1, -1].flatMap(y => [1, -1].flatMap(z => [0, 1, 2].flatMap(i => {
    const near = seenFrom([x, y, z], i);
    return [0, 1, 2].map(j => { const spots = [...near, ...seenFrom([-x, -y, -z], j)]; return { spots, order: FACE.map(f => COLOR[spots[f * 9 + 4]]) }; });
  }))));

  // 把同一種塊（角或邊）放滿它們的位置，扭轉加起來要轉得回來；回傳換位置的次數是偶數、奇數時各自最省的放法。
  // price[位置][塊][轉法]；一個位置一個位置放，記住用掉哪些塊、扭了多少、換了奇數還是偶數次
  function pack(price, twists) {
    const n = price.length, full = (1 << n) - 1, best = new Float64Array((full + 1) * twists * 2).fill(Infinity), how = new Int16Array(best.length);
    best[0] = 0;
    for (let used = 0; used < full; used++) {
      let at = 0;
      for (let m = used; m; m &= m - 1) at++;
      for (let t = 0; t < twists; t++) for (let odd = 0; odd < 2; odd++) {
        const now = best[(used * twists + t) * 2 + odd];
        if (now === Infinity) continue;
        for (let id = n - 1, swap = 0; id >= 0; id--) {
          if (used >> id & 1) { swap ^= 1; continue; }                  // 編號比較大的已經放在前面，等於多換一次
          for (let turn = 0; turn < twists; turn++) {
            const then = ((used | 1 << id) * twists + (t + turn) % twists) * 2 + (odd ^ swap), sum = now + price[at][id][turn];
            if (sum < best[then]) { best[then] = sum; how[then] = id * twists + turn; }
          }
        }
      }
    }
    return [0, 1].map(parity => {
      const pieces = [];
      for (let used = full, t = 0, odd = parity, at = n - 1; at >= 0; at--) {
        const code = how[(used * twists + t) * 2 + odd], turn = code % twists, id = (code - turn) / twists;
        pieces[at] = { id, turn };
        used ^= 1 << id;
        t = (t - turn + twists) % twists;
        for (let m = used >> id; m; m &= m - 1) odd ^= 1;
      }
      return { sum: best[full * twists * 2 + parity], pieces };
    });
  }
  // cost[格][色] → 轉得出來的方塊裡差最少的那一顆 { sum, colors[格] }，都不少於 limit 就是 null
  function assemble(cost, limit) {
    let floor = 0;
    const prices = [CORNERS, EDGES].map(list => list.map(spots => {
      const row = list.map(home => home.map((_, turn) => spots.reduce((sum, s, i) => sum + cost[s][COLOR[home[(i + turn) % home.length]]], 0)));
      floor += Math.min(...row.flat());
      return row;
    }));
    if (floor >= limit) return null;                                    // 每個位置各挑最像的都不夠好，不用細算
    const packed = [pack(prices[0], 3), pack(prices[1], 2)], sums = [0, 1].map(odd => packed[0][odd].sum + packed[1][odd].sum), odd = sums[1] < sums[0] ? 1 : 0;
    if (sums[odd] >= limit) return null;
    const colors = COLOR.slice();
    [CORNERS, EDGES].forEach((list, i) => packed[i][odd].pieces.forEach(({ id, turn }, at) => list[at].forEach((s, j) => { colors[s] = COLOR[list[id][(j + turn) % list[id].length]]; })));
    return { sum: sums[odd], colors };
  }

  // 一串東西的所有排法
  const mixes = list => (list.length ? list.flatMap(x => mixes(list.filter(y => y !== x)).map(rest => [x, ...rest])) : [[]]);

  // 從六種顏色的樣子開始：分成每色 9 格，再用分好的格子重算六種顏色，來回幾次，最後拼起來。都不少於 limit 就是 null
  // seen[面][格] 是 tint，trust[面][格] 是這一格有多可靠
  function build(seen, trust, start, limit) {
    const gains = FACE.map(() => 0);                     // 每一面亮多少：燈光照到的角度不同
    let white = [0, 0];                                  // 最白的那一種當原點，燈光偏黃偏藍就抵銷掉
    let kinds = start(seen, trust);
    const at = (f, k) => { const [a, b, l] = seen[f][k]; return [a - white[0], b - white[1], l - gains[f]]; };
    const level = () => {
      const [x, y] = kinds.reduce((a, b) => (Math.hypot(b[0], b[1]) < Math.hypot(a[0], a[1]) ? b : a));
      if (Math.hypot(x, y) > 0.35) return;
      white = [white[0] + x, white[1] + y];
      kinds = kinds.map(([a, b, l]) => [a - x, b - y, l]);
    };
    const learn = labels => {
      const usable = labels.map((row, f) => row.map((label, k) => (trust[f][k] === 1 ? label : -1)));
      for (let round = 0; round < 2; round++) {
        kinds = kinds.map((kind, c) => { const mine = usable.flatMap((row, f) => row.flatMap((label, k) => (label === c ? [at(f, k)] : []))); return mine.length ? kind.map((_, i) => middle(mine.map(v => v[i]))) : kind; });
        FACE.forEach(f => { const off = usable[f].flatMap((label, k) => (label < 0 ? [] : [at(f, k)[2] - kinds[label][2]])); if (off.length) gains[f] += 0.7 * middle(off); });
        const mean = gains.reduce((a, b) => a + b) / 6;
        FACE.forEach(f => { gains[f] -= mean; });
      }
      level();
    };
    // 差太多的一律算 40：那一格多半被擋住了，不要讓它一格就推翻全部
    const gaps = () => seen.map((cells, f) => cells.map((_, k) => kinds.map(kind => Math.min(40, gap(at(f, k), kind)))));
    level();
    for (let round = 0; round < 5; round++) {
      const label = share(gaps().flatMap((cells, f) => cells.map((row, k) => row.map(v => v * trust[f][k])).filter((_, k) => k !== 4)), 8);
      learn(seen.map((_, f) => Array.from({ length: 9 }, (_, k) => (k === 4 ? f : label[f * 8 + k - (k > 4)]))));
    }
    // 第幾面叫什麼顏色：72 種擺法從最像的開始試，叫錯了（紅和橘、白和黃）就會拼不起來。
    // 中心沒看清楚的那幾面，不知道是剩下的哪幾種顏色，也都試
    const off = gaps(), top = middle(kinds.map(k => k[2])) - middle(USUAL.map(k => k[2])), blind = FACE.filter(f => trust[f][4] < 1);
    const near = kinds.map(([a, b, l]) => USUAL.map(([c, d, m]) => (Math.hypot(a - c, b - d) / 0.14) ** 2 + ((l - m - top) / 0.25) ** 2));
    const list = WAYS.flatMap(({ spots, order }) => mixes(blind).map(mix => {
      const names = order.map((name, f) => (blind.includes(f) ? order[mix[blind.indexOf(f)]] : name));       // 每一堆叫什麼
      return { spots, order, names, prior: names.reduce((sum, name, c) => sum + near[c][name], 0) };
    })).sort((a, b) => a.prior - b.prior);
    let best = null;
    for (const { spots, order, names, prior } of list.slice(0, 12)) {
      const back = FACE.map(name => names.indexOf(name)), table = Array(54), cost = Array(54);
      spots.forEach((s, i) => {
        const f = Math.floor(i / 9), row = back.map(c => off[f][i % 9][c]), least = Math.min(...row);
        table[s] = row.map(v => v - least);
        cost[s] = table[s].map(v => v * trust[f][i % 9]);
      });
      const made = assemble(cost, limit - prior);
      if (made) best = { ...made, own: made.sum, sum: limit = made.sum + prior, spots, order, table, cost };
    }
    return best;
  }

  // 起點一：每一面的中心就是六種顏色
  const centres = seen => seen.map(cells => cells[4]);
  // 起點二：中心印了有顏色的商標、或被擋住時，改從互相最不像的六格開始，再看每一面的中心最像哪一種
  function apart(seen, trust) {
    const all = seen.flatMap((cells, f) => cells.filter((_, k) => trust[f][k] === 1)), usual = all.filter(a => all.filter(b => gap(a, b) < 6).length > 3), cells = [usual, all, seen.flat()].find(list => list.length), kinds = [];
    const far = a => (kinds.length ? Math.min(...kinds.map(kind => gap(a, kind))) : -Math.hypot(a[0], a[1]));
    while (kinds.length < 6) kinds.push(cells.reduce((a, b) => (far(b) > far(a) ? b : a)));
    return share(seen.map((row, f) => kinds.map(kind => Math.min(40, gap(row[4], kind)) * trust[f][4])), 1).map(k => kinds[k]);
  }

  // 一面九格順時針轉 r 下以後，第 k 格是原本的哪一格
  const SPUN = [0, 1, 2, 3].map(r => Array.from({ length: 9 }, (_, k) => { for (let i = 0; i < r; i++) k = [6, 3, 0, 7, 4, 1, 8, 5, 2][k]; return k; }));
  // 是不是同一面：兩邊都看清楚的格子顏色對得上，轉了方向也算；每一面的中心都不同色，所以中心多算一點。看清楚的太少就照 unsure
  function same(a, b, unsure) {
    return SPUN.some(spin => {
      let off = 0, n = 0;
      a.forEach((p, k) => { const q = b[spin[k]], much = k === 4 ? 4 : 1; if (p && q) { off += Math.hypot(p[0] - q[0], p[1] - q[1]) * much; n += much; } });
      return n > 4 ? off / n < 0.15 : unsure;
    });
  }
  const thirds = ({ cells, clear }) => [0, 9, 18].map(from => Array.from({ length: 9 }, (_, i) => (clear[from + i] ? tint(cells[from + i]) : null)));
  // b 的三面裡，哪幾面在 a 也看得到；a、b 是 look 的結果。兩面一樣、剩下那一面被手指擋住，就當成還是同一個角
  function repeats(a, b) {
    const [x, y] = [a, b].map(thirds), list = unsure => [0, 1, 2].filter(k => x.some(face => same(face, y[k], unsure)));
    return list(false).length === 2 ? list(true) : list(false);
  }

  /**
   * 同一個角又看了一次，只補還沒看清楚的格子，其他照舊。a 是上次的 { cells, clear, need }，need 是一定要看清楚的格子；b 是 look 的結果。
   * 回傳 { cells, clear, need }，照 b 的順序，need 是還缺的；不是同一個角就是 null。
   */
  function join(a, b) {
    let from = null, least = 0.2;
    for (const first of [0, 9, 18]) {                                   // 三條邊從哪一條開始數，可能和上次不同
      const at = i => (i + first) % 27, off = CELLS.flatMap((_, i) => { if (!a.clear[at(i)] || !b.clear[i]) return []; const [p, q] = [a.cells[at(i)], b.cells[i]].map(tint); return [Math.hypot(p[0] - q[0], p[1] - q[1])]; });
      const mean = off.reduce((sum, v) => sum + v, 0) / off.length;
      if (off.length > 8 && mean < least) { from = at; least = mean; }
    }
    return from && {
      cells: b.cells.map((cell, i) => (a.clear[from(i)] ? a.cells[from(i)] : cell)),
      clear: b.clear.map((ok, i) => ok || a.clear[from(i)]), need: b.clear.map((ok, i) => !ok && a.need[from(i)]),
    };
  }

  /**
   * shots 是兩次看到的 { cells, clear }（look 的結果），順序不限，兩次要是相對的兩個角。
   * 回傳 { colors, odd, bent, need, names, worst }：colors 是 54 格各是哪一色（黃色朝上、綠色在前，編號照 Cube.SPOTS）；
   * odd 是不確定的格子，need 是它們在兩次各是第幾格（27 個 true、false）；bent 是只有一塊對不上，而且就是那一塊被扭過；
   * names 是兩次各看到哪三面；worst 是哪一次錯太多、要整個重拍，沒有就是 -1。
   */
  function solve(shots) {
    let best = null;
    // 有的手機給的前鏡頭畫面已經左右相反。這時照原樣拼也常常拼得起來，只是紅和橘叫反了，所以兩種都拼，用比較合的
    for (const flip of [0, 1]) for (const start of [centres, apart]) {
      // 左右相反時，順時針變逆時針：第 0 面和第 2 面對調，每一面的兩條邊也對調
      const from = CELLS.map(({ k, a, b }) => (flip ? (2 - k) * 9 + (a - 0.5) * 3 + b - 0.5 : k * 9 + (b - 0.5) * 3 + a - 0.5));
      const [cells, clear] = ['cells', 'clear'].map(key => shots.flatMap(shot => from.map(i => shot[key][i])));
      const split = list => FACE.map(f => list.slice(f * 9, f * 9 + 9)), seen = split(cells.map(cell => tint(cell ?? [0, 0, 0]))), trust = split(clear.map((ok, i) => (cells[i] ? ok ? 1 : 0.02 : 0)));
      const made = build(seen, trust, start, (best?.sum ?? Infinity) - flip * 6);
      if (made) best = { ...made, sum: made.sum + flip * 6, clear, from };
    }
    const { colors, own, spots, order, table, cost, clear, from } = best;
    // 換成別的顏色也拼得起來、差得不多：多半是幾格都被手指擋住，或紅和橘分不清
    const loose = s => !!assemble(cost.map((row, i) => (i === s ? row.map((v, c) => (c === colors[s] ? 99 : v)) : row)), own + 6);
    const off = spots.map(s => SPOTS[s].kind > 1 && table[s][colors[s]] > 4), wrong = spots.filter((_, i) => off[i] && clear[i]);
    // 對不上的剛好是一塊，看到的就是那一塊轉了方向：不是看錯，是真的被扭過
    const bent = Coach.PIECES.some(piece => piece.length === wrong.length && piece.every(s => wrong.includes(s))
      && piece.some((_, turn) => piece.every((s, i) => !table[s][colors[piece[(i + turn) % piece.length]]])));
    const odd = spots.map((s, i) => SPOTS[s].kind > 1 && (clear[i] && off[i] || !bent && loose(s)));
    const bad = [0, 1].map(k => wrong.filter(s => Math.floor(spots.indexOf(s) / 27) === k).length);
    return {
      sum: best.sum, colors: colors.map(c => NAMES[c]), odd: spots.filter((_, i) => odd[i]), bent, need: [0, 27].map(k => from.map((_, i) => odd[k + from.indexOf(i)])),
      names: [0, 1].map(k => order.slice(k * 3, k * 3 + 3).map(c => NAMES[c])), worst: wrong.length < 4 ? -1 : bad[1] > bad[0] ? 1 : 0,
    };
  }

  return { look, read, guide, repeats, join, solve, seenFrom, CELLS, on };
})();
