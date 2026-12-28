// 看懂鏡頭畫面：look 在一張畫面裡找出方塊的一面、讀出九格的顏色；solve 把看過的六面拼成一顆轉得出來的方塊。
// 只做計算，不碰鏡頭和畫面，所以能直接拿照片測。全部在這台裝置上算。
const Vision = (() => {
  // ---------- 找出一面 ----------
  // 每一格是一小塊顏色均勻的地方，九格排成 3×3：先找均勻的小塊，再找排得最整齊的九塊

  // 一秒要看十幾張，工作用的陣列留著重複用
  let desk = null;
  function room(size) {
    if (desk?.size !== size) desk = { size, row: new Uint16Array(size * 3), soft: new Uint8Array(size * 3), slope: new Uint8Array(size), seen: new Uint8Array(size), stack: new Int32Array(size) };
    return desk;
  }

  // 每點和周圍 8 點平均，去掉雜訊；一點四個數字變三個
  function smooth(data, w, h) {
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
  // 變化小於 limit 的點連成一塊，留下大小合適、又方又實的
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
      if (n < 30 || n > w * h / 9 || Math.max(red, green, blue) < 40 * n) continue;       // 太小、太大、黑色塑膠
      const x = sx / n, y = sy / n, a = xx / n - x * x, b = yy / n - y * y, c = xy / n - x * y;
      const off = Math.sqrt((a - b) ** 2 / 4 + c * c), long = (a + b) / 2 + off, short = (a + b) / 2 - off;
      const solid = n / (12 * Math.sqrt(long * short));                                   // 實心的長方形是 1
      if (solid < 0.76 || solid > 1.25) continue;
      if (short > long * 0.4) out.push({ x, y, side: Math.sqrt(n) + 2.5, spread: [a, b, c] });
      else if (short > long * 0.17) {                                                     // 同色的兩格黏在一起，拆成兩格
        const tilt = Math.atan2(2 * c, a - b) / 2, reach = Math.sqrt(long * 12) / 4;
        for (const k of [-reach, reach]) out.push({ x: x + Math.cos(tilt) * k, y: y + Math.sin(tilt) * k, side: Math.sqrt(n / 2) + 2.5 });
      }
    }
    return out;
  }

  // 格子的位置都寫成 o + p·u + q·v：o 是中心那一格，u 往右一格，v 往下一格。
  // 小塊落在哪一格（p、q 是 -2～2，超過 1 就是這一面外面），每格留最準的一塊
  function settle(list, { o, u, v }) {
    const area = u[0] * v[1] - u[1] * v[0], pitch = Math.sqrt(Math.abs(area)), best = new Map();
    for (const { x, y, side, spread } of list) {
      const a = ((x - o[0]) * v[1] - (y - o[1]) * v[0]) / area, b = (u[0] * (y - o[1]) - u[1] * (x - o[0])) / area;
      const p = Math.round(a), q = Math.round(b), off = Math.hypot(a - p, b - q), key = p * 10 + q;
      if (Math.abs(p) > 2 || Math.abs(q) > 2 || off > 0.22 || side < pitch * 0.5 || side > pitch * 1.15) continue;
      if (!(best.get(key)?.off <= off)) best.set(key, { p, q, off, x, y, spread });
    }
    return [...best.values()];
  }
  // 最小平方法求 o、u、v
  function fit(points) {
    const m = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], right = [[0, 0], [0, 0], [0, 0]];
    for (const { p, q, x, y } of points) [1, p, q].forEach((a, i) => { [1, p, q].forEach((b, j) => { m[i][j] += a * b; }); right[i][0] += a * x; right[i][1] += a * y; });
    for (let i = 0; i < 3; i++) {
      if (Math.abs(m[i][i]) < 1e-6) return null;
      for (let j = 0; j < 3; j++) {
        if (i === j) continue;
        const k = m[j][i] / m[i][i];
        for (let c = i; c < 3; c++) m[j][c] -= k * m[i][c];
        right[j] = [right[j][0] - k * right[i][0], right[j][1] - k * right[i][1]];
      }
    }
    const [o, u, v] = right.map(([x, y], i) => [x / m[i][i], y / m[i][i]]);
    return { o, u, v };
  }
  const tidy = blocks => blocks.reduce((sum, { off }) => sum + 1 - off * 1.5, 0);
  // 3×3 的旁邊還有一整排格子：可能跨在兩面的交界，也可能是牆上的磁磚。拆開的不算，背景裡長長的一塊也會拆成兩格
  const spills = near => ['p', 'q'].some((way, i) => [2, -2].some(edge => near.filter(block => block.spread && block[way] === edge && Math.abs(block['qp'[i]]) < 2).length > 1));
  // 從三塊開始，把 3×3 的範圍套到最多塊的地方，再重新對準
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
      const near = settle(list, grid), inside = near.filter(({ p, q }) => Math.abs(p) < 2 && Math.abs(q) < 2);
      found = { ...grid, inside, tidy: tidy(inside), spill: spills(near) };
    }
    // 差不多整齊時選比較大的，背景裡的格子通常比手上的方塊小
    return found && { ...found, score: found.tidy - (found.spill ? 1.5 : 0) + Math.min(1, Math.hypot(...found.u) / 40) / 2 };
  }
  // 九格跨在兩面上：同一面的格子歪的方向一樣，到了另一面就不一樣。一排一排比，直的橫的都比
  function folds({ u, v, inside }) {
    const lean = ({ spread: [a, b, c] }) => {
      const across = v[1] ** 2 * a - 2 * v[0] * v[1] * c + v[0] ** 2 * b, down = u[1] ** 2 * a - 2 * u[0] * u[1] * c + u[0] ** 2 * b;
      return ((u[0] * v[1] + u[1] * v[0]) * c - u[1] * v[1] * a - u[0] * v[0] * b) / Math.sqrt(across * down);
    };
    const whole = inside.filter(block => block.spread);
    return ['p', 'q'].some(way => {
      const rows = [-1, 0, 1].map(k => whole.filter(block => block[way] === k).map(lean)).filter(row => row.length).map(row => row.reduce((a, b) => a + b) / row.length);
      return Math.max(...rows) - Math.min(...rows) > 0.28;
    });
  }
  // 所有排得成 3×3 的擺法
  function lattices(list) {
    const all = [];
    const alike = (a, b) => a.side < b.side * 1.5 && b.side < a.side * 1.5;
    for (const a of list) for (const b of list) {
      const x = b.x - a.x, y = b.y - a.y, d = Math.hypot(x, y);
      if (x <= Math.abs(y) * 0.98 || d < a.side * 0.9 || d > a.side * 1.8 || !alike(a, b)) continue;      // b 在 a 的右邊，歪在 45 度內
      let c = null, near = d * 0.35;
      for (const e of list) { const r = Math.hypot(e.x - a.x + y, e.y - a.y - x); if (r < near && alike(a, e)) { c = e; near = r; } }
      const found = c && grow(list, { o: [a.x, a.y], u: [x, y], v: [c.x - a.x, c.y - a.y] });
      if (found) all.push(found);
    }
    return all;
  }

  // 九格的顏色，由左到右、由上到下。只取每格中間一塊；反光會讓顏色變淡，所以取比較不淡的那一半。
  // 中心那格常印著商標，改看四周。有一格在畫面外就是 null
  function sample(s, w, h, { o, u, v }) {
    const cells = [];
    for (let q = -1; q <= 1; q++) for (let p = -1; p <= 1; p++) {
      const dots = [];
      for (let b = -3; b <= 3; b++) for (let a = -3; a <= 3; a++) {
        if (!p && !q && Math.abs(a) < 3 && Math.abs(b) < 3) continue;
        const x = Math.round(o[0] + u[0] * (p + a / 11) + v[0] * (q + b / 11)), y = Math.round(o[1] + u[1] * (p + a / 11) + v[1] * (q + b / 11));
        if (x < 0 || y < 0 || x >= w || y >= h) return null;
        dots.push(s.subarray((y * w + x) * 3, (y * w + x) * 3 + 3));
      }
      dots.sort((a, b) => Math.min(...a) - Math.min(...b));
      const some = dots.slice(dots.length * 0.2, dots.length * 0.55);
      cells.push([0, 1, 2].map(k => some.reduce((sum, dot) => sum + dot[k], 0) / some.length));
    }
    return cells;
  }

  /**
   * 找畫面裡的一面，找不到就是 null。給 { data, width, height }（RGBA），短邊 320 點左右就夠。
   * 回傳 { o, u, v, cells, hint }：cells 是九格的 [r, g, b]；hint 是還不能收下的原因：far 太遠、
   * near 有一部分在畫面外（cells 可能是 null）、tilt 沒有正對、part 有幾格看不清楚，空字串就是看清楚了。
   */
  function look({ data, width: w, height: h }) {
    const s = smooth(data, w, h), g = slopes(s, w, h);
    // 光線和方塊不同，格子之間的線有深有淺，幾種標準都試
    const all = [6, 10, 18, 32].flatMap(limit => lattices(patches(s, g, w, h, limit)));
    if (!all.length) return null;
    const best = all.reduce((a, b) => (b.score > a.score ? b : a)), cells = sample(s, w, h, best);
    const { o, u, v, inside } = best, across = Math.hypot(...u), down = Math.hypot(...v), [short, long] = across < down ? [across, down] : [down, across];
    if (!cells && (inside.length < 6 || short < 14)) return null;
    // 往旁邊挪一排還更整齊：可能跨在兩面的交界
    const shifted = all.some(other => other.tidy > best.tidy && Math.abs(Math.hypot(other.o[0] - o[0], other.o[1] - o[1]) / across - 1.1) < 0.5);
    const tilt = short < long * 0.8 || Math.abs(u[0] * v[0] + u[1] * v[1]) > across * down * 0.26 || best.spill || shifted || folds(best);
    const part = inside.length < 8 || inside.filter(block => block.spread).length < 6 || inside.length - best.tidy > 1.1;
    const out = [-1.4, 1.4].some(p => [-1.4, 1.4].some(q => { const x = o[0] + u[0] * p + v[0] * q, y = o[1] + u[1] * p + v[1] * q; return x < 0 || y < 0 || x > w || y > h; }));
    const hint = short < 14 ? 'far' : !cells || out && (tilt || part) ? 'near' : tilt ? 'tilt' : part ? 'part' : '';
    return { o, u, v, cells, hint };
  }
  // 照指定的格線讀，自己按「拍這一面」時用
  const read = ({ data, width, height }, grid) => sample(smooth(data, width, height), width, height, grid);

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
  // 不管六面照什麼順序、轉了幾格給鏡頭看，真的方塊幾乎只有一種拼法。所以每一格不必都看對：
  // 找「轉得出來的方塊」裡和看到的顏色差最少的那一顆，看錯或被手指擋住的幾格就跟著改對了。

  const NAMES = 'UDFBRL', FACE = [0, 1, 2, 3, 4, 5], TURNS = [0, 1, 2, 3];
  // 白色當原點時，六種顏色大概在 tint 的哪裡；只用來認出哪一堆是哪一色
  const USUAL = [[0.09, 0.72, 0], [0, 0, 0.06], [-0.68, -0.04, -0.45], [-0.3, -0.72, -0.4], [0.5, 0.62, 0], [0.8, 0.42, -0.25]];
  // 看到的九格順時針轉 r 下以後，第 k 格是原本的哪一格
  const SPUN = TURNS.map(r => Array.from({ length: 9 }, (_, k) => { for (let i = 0; i < r; i++) k = [6, 3, 0, 7, 4, 1, 8, 5, 2][k]; return k; }));
  const GRIDS = [...NAMES].map(Cube.grid);
  const PLACES = Coach.PIECES.map(spots => spots.map(s => { const face = NAMES.indexOf(Cube.SPOTS[s].face); return { face, k: GRIDS[face].indexOf(s) }; }));
  const CORNERS = PLACES.filter(p => p.length === 3), EDGES = PLACES.filter(p => p.length === 2);
  const ORDERS = (function permute(list) { return list.length ? list.flatMap(x => permute(list.filter(y => y !== x)).map(rest => [x, ...rest])) : [[]]; })(FACE);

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
            const next = ((used | 1 << id) * twists + (t + turn) % twists) * 2 + (odd ^ swap), sum = now + price[at][id][turn];
            if (sum < best[next]) { best[next] = sum; how[next] = id * twists + turn; }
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

  // cost[面][看到的格][色]（面和色照 NAMES 排）→ 轉得出來的方塊裡差最少的那一顆 { sum, spins[面], colors[面][格] }，
  // 都不少於 limit 就是 null。沒照說明的方向拿會多加一點，只在兩種拼法難分時有影響。
  // budget.left 是還能細算幾次：看得清楚時一兩次就找到，亂照的不要算個沒完
  function assemble(cost, limit, budget) {
    const looks = cost.map(cells => cells.map(row => row.indexOf(Math.min(...row))));
    // 轉了還是一樣的面（整面同色、對稱），同樣的方向只試一次
    const ways = looks.map(look => TURNS.filter(r => !TURNS.slice(0, r).some(q => SPUN[r].every((k, i) => look[k] === look[SPUN[q][i]]))));
    // 每個位置在各種轉法下最少差多少，加起來就是這種轉法的下限；從最有希望的開始試
    const floors = PLACES.map(places => {
      const n = places.length, table = new Float64Array(4 ** n).fill(Infinity);
      for (let code = 0; code < table.length; code++) {
        const rows = places.map(({ face, k }, i) => cost[face][SPUN[code >> 2 * i & 3][k]]);
        for (const home of n === 3 ? CORNERS : EDGES) for (let turn = 0; turn < n; turn++) {
          let sum = 0;
          for (let i = 0; i < n; i++) sum += rows[i][home[(i + turn) % n].face];
          if (sum < table[code]) table[code] = sum;
        }
      }
      return { places, table };
    });
    const tries = [];
    for (let code = 0; code < 4096; code++) {
      const spins = FACE.map(f => code >> 2 * f & 3);
      if (spins.some((r, f) => !ways[f].includes(r))) continue;
      const sides = spins.slice(2), off = 2 * Math.min(...TURNS.map(up => sides.filter(r => r !== up).length + (up && 0.5))) + (spins[0] && 0.1) + (spins[1] && 0.1);
      tries.push({ spins, off, least: floors.reduce((sum, { places, table }) => sum + table[places.reduce((c, { face }, i) => c | spins[face] << 2 * i, 0)], off) });
    }
    tries.sort((a, b) => a.least - b.least);
    let best = null;
    for (const { spins, off, least } of tries) {
      if (least >= limit || !budget.left) break;
      let floor = off;
      const prices = [CORNERS, EDGES].map(list => {
        const price = list.map(places => {
          const n = places.length, rows = places.map(({ face, k }) => cost[face][SPUN[spins[face]][k]]);
          return list.map(home => home.map((_, turn) => rows.reduce((sum, row, i) => sum + row[home[(i + turn) % n].face], 0)));
        });
        // 每個位置、每一塊各自至少差多少，先確認還有機會再細算
        const low = price.map(row => Math.min(...row.flat()));
        floor += low.reduce((a, b) => a + b) + list.reduce((sum, _, id) => sum + Math.min(...price.map((row, at) => Math.min(...row[id]) - low[at])), 0);
        return price;
      });
      if (floor >= limit) continue;
      budget.left--;
      const packed = [pack(prices[0], 3), pack(prices[1], 2)];
      for (const odd of [0, 1]) {
        const sum = off + packed[0][odd].sum + packed[1][odd].sum;
        if (sum >= limit) continue;
        const colors = FACE.map(f => Array(9).fill(f));
        [CORNERS, EDGES].forEach((list, i) => packed[i][odd].pieces.forEach(({ id, turn }, at) => list[at].forEach(({ face, k }, j) => { colors[face][k] = list[id][(j + turn) % list[id].length].face; })));
        best = { sum, spins, colors };
        limit = sum;
      }
    }
    return best;
  }

  // 從六種顏色的樣子開始：分成每色 9 格，再用分好的格子重算六種顏色，來回幾次，最後拼起來。都不少於 limit 就是 null
  function build(seen, start, limit) {
    const gains = FACE.map(() => 0);                     // 每一面拍的時候，鏡頭自己調了多少亮度
    let white = [0, 0];                                  // 最白的那一種當原點，燈光偏黃偏藍就抵銷掉
    let kinds = start(seen);
    const at = (f, k) => { const [a, b, l] = seen[f][k]; return [a - white[0], b - white[1], l - gains[f]]; };
    const level = () => {
      const [x, y] = kinds.reduce((a, b) => (Math.hypot(b[0], b[1]) < Math.hypot(a[0], a[1]) ? b : a));
      if (Math.hypot(x, y) > 0.35) return;
      white = [white[0] + x, white[1] + y];
      kinds = kinds.map(([a, b, l]) => [a - x, b - y, l]);
    };
    const learn = labels => {
      for (let round = 0; round < 2; round++) {
        kinds = FACE.map(c => [0, 1, 2].map(i => middle(labels.flatMap((row, f) => row.map((label, k) => (label === c ? at(f, k)[i] : null)).filter(v => v !== null)))));
        FACE.forEach(f => { gains[f] += 0.7 * middle(labels[f].map((label, k) => at(f, k)[2] - kinds[label][2])); });
        const mean = gains.reduce((a, b) => a + b) / 6;
        FACE.forEach(f => { gains[f] -= mean; });
      }
      level();
    };
    // 差太多的一律算 40：那一格多半被擋住了，不要讓它一格就推翻全部
    const costs = () => seen.map((cells, f) => cells.map((_, k) => kinds.map(kind => Math.min(40, gap(at(f, k), kind)))));
    level();
    for (let round = 0; round < 5; round++) {
      const label = share(costs().flatMap(cells => cells.filter((_, k) => k !== 4)), 8);
      learn(seen.map((_, f) => Array.from({ length: 9 }, (_, k) => (k === 4 ? f : label[f * 8 + k - (k > 4)]))));
    }
    // 第幾面叫什麼顏色：試最像的幾種叫法，叫反了（紅和橘、白和黃）就會拼不起來
    const budget = { left: 120 };
    let best = null;
    const attempt = (order, prior) => {
      const back = FACE.map(name => order.indexOf(name)), cost = costs();
      const table = back.map(f => cost[f].map(row => back.map(c => row[c] - Math.min(...row))));
      const made = assemble(table, limit - prior, budget);
      if (made) best = { ...made, sum: limit = made.sum + prior, prior, back, table };
    };
    const top = middle(kinds.map(k => k[2])) - middle(USUAL.map(k => k[2]));
    const near = kinds.map(([a, b, l]) => USUAL.map(([c, d, m]) => (Math.hypot(a - c, b - d) / 0.14) ** 2 + ((l - m - top) / 0.25) ** 2));
    const list = ORDERS.map(order => ({ order, prior: order.reduce((sum, name, f) => sum + near[f][name], 0) })).sort((a, b) => a.prior - b.prior);
    for (const { order, prior } of list.slice(0, 8)) if (prior < list[0].prior + 30) attempt(order, prior - list[0].prior);
    return best;
  }

  // 起點一：每一面的中心就是六種顏色
  const centres = seen => seen.map(cells => cells[4]);
  // 起點二：中心印了有顏色的商標時，改從互相最不像的六格開始，再看每一面的中心最像哪一種
  function apart(seen) {
    const all = seen.flat(), usual = all.filter(a => all.filter(b => gap(a, b) < 6).length > 3), cells = usual.length ? usual : all, kinds = [];
    const far = a => (kinds.length ? Math.min(...kinds.map(kind => gap(a, kind))) : -Math.hypot(a[0], a[1]));
    while (kinds.length < 6) kinds.push(cells.reduce((a, b) => (far(b) > far(a) ? b : a)));
    const cost = seen.map(row => kinds.map(kind => Math.min(40, gap(row[4], kind)))), sum = order => order.reduce((total, k, f) => total + cost[f][k], 0);
    return ORDERS.reduce((a, b) => (sum(b) < sum(a) ? b : a)).map(k => kinds[k]);
  }

  // 是不是同一面：九格的顏色對得上，轉了方向也算；每一面的中心都不同色，所以中心多算一點
  function same(a, b) {
    const [x, y] = [a, b].map(cells => cells.map(tint));
    return SPUN.some(spin => {
      const off = x.map(([p, q], k) => Math.hypot(p - y[spin[k]][0], q - y[spin[k]][1]));
      return off.reduce((sum, d) => sum + d) / 9 + off[4] / 3 < 0.2;
    });
  }

  /**
   * faces 是六面各九格的 [r, g, b]（look 的 cells），順序和方向都不限。
   * 回傳 { colors, odd, names, worst }：colors 是 54 格各是哪一色（黃色朝上、綠色在前，編號照 Cube.SPOTS）；
   * odd 是和看到的對不上、要再看一次的格子；names 是 faces 的每一面叫什麼；
   * worst 是哪一面要重看，六面兜得起來就是 -1；twice 是那一面其實看了兩次，另外還少一面。
   */
  function solve(faces) {
    let best = null;
    // 有的手機給的前鏡頭畫面已經左右相反，照原樣拼不起來，或要把紅橘、白黃叫反才拼得起來；這時翻回來再拼一次，用比較合的
    for (const flip of [false, true]) {
      const seen = faces.map(cells => cells.map((_, k) => tint(cells[flip ? k + 2 - k % 3 * 2 : k])));
      for (const start of [centres, apart]) {
        const made = build(seen, start, best?.sum ?? Infinity);
        if (!made) break;
        const { sum, prior, colors, spins, back, table } = made;
        const odd = colors.map((row, f) => [...row.keys()].filter(k => table[f][SPUN[spins[f]][k]][row[k]] > 4)), many = odd.flat().length;
        const flat = Array(54);
        colors.forEach((row, f) => row.forEach((c, k) => { flat[GRIDS[f][k]] = NAMES[c]; }));
        best = {
          sum, prior, spins, back, flip, colors: flat, names: FACE.map(f => NAMES[back.indexOf(f)]),
          odd: odd.flatMap((list, f) => list.map(k => GRIDS[f][k])),
          worst: many < 4 ? -1 : back[odd.reduce((a, list, f) => (list.length > odd[a].length ? f : a), 0)],
        };
        if (best.worst < 0) break;
      }
      if (best.worst < 0 && !best.prior) break;
    }
    const again = best.worst < 0 ? -1 : faces.findIndex((cells, f) => faces.slice(0, f).some(other => same(cells, other)));
    return again < 0 ? best : { ...best, worst: again, twice: true };
  }

  return { look, read, same, solve };
})();
