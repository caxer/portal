/* 走動：拖曳轉頭、點地板或按鍵移動、找路、自動導覽。座標單位公尺，朝向 0 是平面圖的上方，順時針。 */
const R = .2, PI = Math.PI, DEG = PI / 180, clamp = (v, a, b) => v < a ? a : v > b ? b : v, wrap = a => ((a + PI) % (2 * PI) + 2 * PI) % (2 * PI) - PI;

export function createWalk({ grid, cam, canvas, still, onStop = () => { }, onMark = () => { } }) {
  /* 走路地圖：0 可以走、1 家具、2 牆；near 是離最近障礙幾公尺 */
  const { cell, w: NX, h: NY } = grid, cells = new Uint8Array(NX * NY); { let k = 0; for (const m of grid.g.matchAll(/(\d)(?:x(\d+);)?/g)) { const n = +(m[2] ?? 1); cells.fill(+m[1], k, k + n); k += n; } }
  const near = new Float32Array(NX * NY).fill(9), at = (x, y) => x < 0 || y < 0 || x >= NX || y >= NY ? 0 : near[y * NX + x];
  for (let k = 0; k < cells.length; k++) if (cells[k]) near[k] = 0;
  for (const s of [1, -1]) for (let i = 0; i < NX * NY; i++) { const k = s > 0 ? i : NX * NY - 1 - i, x = k % NX, y = (k - x) / NX; near[k] = Math.min(near[k], at(x - s, y) + cell, at(x, y - s) + cell, at(x - s, y - s) + cell * 1.414, at(x + s, y - s) + cell * 1.414); }
  const room = (x, z) => { const a = x / cell - .5, b = z / cell - .5, i = Math.floor(a), j = Math.floor(b), u = a - i, v = b - j; return (at(i, j) * (1 - u) + at(i + 1, j) * u) * (1 - v) + (at(i, j + 1) * (1 - u) + at(i + 1, j + 1) * u) * v; };
  const wall = (x, z) => { const i = Math.floor(x / cell), j = Math.floor(z / cell); return i < 0 || j < 0 || i >= NX || j >= NY || cells[j * NX + i] === 2; };
  /* a 到 b 的直線上每一點都合格 */
  const line = (a, b, ok) => { const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / .04) || 1; for (let k = 0; k <= n; k++) if (!ok(a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n)) return false; return true; };
  /* 只算連成一片的地板：淋浴間、床和牆的夾縫站得下卻走不進去，點到時要停在外面 */
  const open = new Uint8Array(NX * NY); { let most = []; const seen = new Uint8Array(NX * NY); for (let s = 0; s < seen.length; s++) { if (seen[s] || near[s] < R) continue; const q = [s]; seen[s] = 1; for (const k of q) for (const n of [k - NX - 1, k - NX, k - NX + 1, k - 1, k + 1, k + NX - 1, k + NX, k + NX + 1]) if (!seen[n] && near[n] >= R) { seen[n] = 1; q.push(n); } if (q.length > most.length) most = q; } for (const k of most) open[k] = 1; }
  /* 離這點最近、走得到的位置。隔著牆的不算，不然點靠牆的沙發會繞到牆後面的書房去 */
  function spot(x, z) {
    const i = Math.floor(x / cell), j = Math.floor(z / cell); let best = null, d = 1e9;
    for (let r = 0; r < NY && (r - 1) * cell < d; r++) for (let b = -r; b <= r; b++) for (let a = -r; a <= r; a += Math.abs(b) === r ? 1 : 2 * r) { if (at(i + a, j + b) < R + .02 || !open[(j + b) * NX + i + a]) continue; const p = [(i + a + .5) * cell, (j + b + .5) * cell], q = Math.hypot(p[0] - x, p[1] - z); if (q < d && line(p, [x, z], (u, v) => !wall(u, v))) { d = q; best = p; } }
    return best;
  }

  /* 找路：A*，靠近家具的格子貴一點，會走在走道中間 */
  function route(from, to) {
    const s = spot(...from), e = spot(...to), id = p => Math.floor(p[1] / cell) * NX + Math.floor(p[0] / cell); if (!s || !e || id(s) === id(e)) return null; const S = id(s), E = id(e), g = new Float32Array(NX * NY).fill(1e9), par = new Int32Array(NX * NY).fill(-1), ex = E % NX, ey = (E - ex) / NX, heap = [[0, S]]; g[S] = 0;
    const push = v => { heap.push(v); let k = heap.length - 1; while (k) { const p = k - 1 >> 1; if (heap[p][0] <= heap[k][0]) break; [heap[p], heap[k]] = [heap[k], heap[p]]; k = p; } }, pop = () => { const o = heap[0], l = heap.pop(); if (heap.length) { heap[0] = l; let k = 0; for (;;) { let c = 2 * k + 1; if (c >= heap.length) break; if (c + 1 < heap.length && heap[c + 1][0] < heap[c][0]) c++; if (heap[k][0] <= heap[c][0]) break; [heap[k], heap[c]] = [heap[c], heap[k]]; k = c; } } return o; };
    while (heap.length) { const [f, k] = pop(); if (k === E) break; const x = k % NX, y = (k - x) / NX; if (f - Math.hypot(ex - x, ey - y) > g[k] + .01) continue; for (let b = -1; b < 2; b++) for (let a = -1; a < 2; a++) { if (!a && !b) continue; const c = at(x + a, y + b); if (c < R) continue; const n = (y + b) * NX + x + a, q = g[k] + Math.hypot(a, b) * (1 + 1.6 * Math.max(0, 1 - c / .5)); if (q < g[n] - 1e-4) { g[n] = q; par[n] = k; push([q + Math.hypot(ex - x - a, ey - y - b), n]); } } }
    const p = []; for (let k = E; k >= 0; k = par[k]) p.push([(k % NX + .5) * cell, (Math.floor(k / NX) + .5) * cell]); p.reverse(); p[0] = from;
    /* 拉直再把轉角磨圓 */
    const q = [p[0]]; for (let i = 0; i < p.length - 1;) { let j = p.length - 1; for (; j > i + 1; j--) { const r = clamp(Math.min(room(...p[i]), room(...p[j])) - .01, .02, .3); if (line(p[i], p[j], (x, z) => room(x, z) >= r)) break; } q.push(p[j]); i = j; }
    const o = []; for (let i = 0; i < q.length; i++) { if (!i || i === q.length - 1) { o.push(q[i]); continue; } const a = q[i - 1], b = q[i], c = q[i + 1], la = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, lc = Math.hypot(c[0] - b[0], c[1] - b[1]) || 1, r = Math.min(.5, la / 2, lc / 2), u = [b[0] + (a[0] - b[0]) / la * r, b[1] + (a[1] - b[1]) / la * r], v = [b[0] + (c[0] - b[0]) / lc * r, b[1] + (c[1] - b[1]) / lc * r]; for (let k = 0; k <= 6; k++) { const t = k / 6; o.push([0, 1].map(d => u[d] * (1 - t) ** 2 + 2 * b[d] * t * (1 - t) + v[d] * t * t)); } }
    return o;
  }

  /* 照這個位移走一步。碰到東西就往離它遠的方向推開，斜斜碰到牆、桌邊或門框會順著滑過去，不會一碰就停住；推完沒有往前就不動，頂在牆角才不會抖 */
  function shift(dx, dz) {
    let x = me.x + dx, z = me.z + dz;
    for (let k = 0; k < 4; k++) { const r = room(x, z); if (r >= R) break; const a = room(x + .03, z) - room(x - .03, z), b = room(x, z + .03) - room(x, z - .03), l = Math.hypot(a, b) || 1; x += a / l * (R + .001 - r); z += b / l * (R + .001 - r); }
    const a = x - me.x, b = z - me.z; if (room(x, z) < R - .005 || a * dx + b * dz < 0) return false; me.x = x; me.z = z; return a * a + b * b > .01 * (dx * dx + dz * dz);
  }

  const me = { x: 6, z: 11.8, h: 1.52, yaw: -PI / 2, pitch: -.04, fov: 0 }, vel = [0, 0], turn = { yaw: 0, pitch: 0 }, keys = new Set(); let path = null, along = 0, len = 0, seg = [], tour = null, zoom = 1, bob = 0;
  const setPath = p => { path = p; along = 0; len = 0; seg = p ? p.slice(1).map((q, k) => { const l = Math.hypot(q[0] - p[k][0], q[1] - p[k][1]); len += l; return l; }) : []; };
  const pointAt = d => { let k = 0; while (k < seg.length - 1 && d > seg[k]) d -= seg[k++]; const t = seg[k] ? clamp(d / seg[k], 0, 1) : 1, a = path[k], b = path[k + 1] ?? a; return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]; };
  /* 走完一圈的話回報第 0 站，再按就從頭開始 */
  const halt = () => { const t = tour; tour = null; setPath(null); if (t) onStop(t.k % t.stops.length); };
  /* 換位置時拉近拉遠也還原，不然整間都是放大的 */
  function put(x, z, yaw, pitch = -.05) { setPath(null); me.x = x; me.z = z; if (yaw !== undefined) me.yaw = yaw; me.pitch = pitch; me.fov = 0; zoom = 1; vel[0] = vel[1] = turn.yaw = turn.pitch = 0; }

  /* ── 輸入 ── */
  const ptr = new Map(); let drag = null, pinch = 0; const apart = () => { const [a, b] = [...ptr.values()]; return Math.max(20, Math.hypot(a[0] - b[0], a[1] - b[1])); };
  canvas.addEventListener('pointerdown', e => {
    if (e.button) return; canvas.setPointerCapture(e.pointerId); canvas.focus({ preventScroll: true }); ptr.set(e.pointerId, [e.clientX, e.clientY]); turn.yaw = turn.pitch = 0;
    drag = ptr.size === 1 ? { x: e.clientX, y: e.clientY, t: e.timeStamp, on: false } : null; if (ptr.size === 2) pinch = apart() * zoom;
  });
  canvas.addEventListener('pointermove', e => {
    const p = ptr.get(e.pointerId); if (!p) return; const dx = e.clientX - p[0], dy = e.clientY - p[1]; p[0] = e.clientX; p[1] = e.clientY;
    if (ptr.size === 2) { zoom = clamp(pinch / apart(), .55, 1.12); return; }
    /* 看離起點多遠，不是累計走了多長：手指按著會抖，累計的話點一下也會被當成拖曳 */
    if (!drag || !drag.on && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < (e.pointerType === 'mouse' ? 5 : 10)) return;
    if (tour) halt(); const k = cam.fov * DEG / canvas.clientHeight * 1.15, v = .4 / Math.max(.008, (e.timeStamp - drag.t) / 1000); drag.on = true; drag.t = e.timeStamp; me.yaw -= dx * k; me.pitch = clamp(me.pitch + dy * k, -1.2, 1.1); turn.yaw = -dx * k * v; turn.pitch = dy * k * v;
  });
  /* 停住一下才放手，畫面就要留在那裡；甩出去才多轉一點 */
  const lift = e => { const d = drag; ptr.delete(e.pointerId); drag = null; if (d && !d.on && e.type === 'pointerup') tap(e.clientX, e.clientY); if (d && e.timeStamp - d.t > 80) turn.yaw = turn.pitch = 0; };
  canvas.addEventListener('pointerup', lift); canvas.addEventListener('pointercancel', lift);
  /* 照滾動量縮放：觸控板一次滑動會送出幾十個小事件，每個都算一格就一下衝到底；ctrlKey 是觸控板的兩指開合 */
  canvas.addEventListener('wheel', e => { e.preventDefault(); zoom = clamp(zoom * Math.exp(clamp(e.deltaY * (e.deltaMode ? 33 : 1) * (e.ctrlKey ? 8 : 1), -120, 120) * .0006), .55, 1.12); }, { passive: false });
  const MOVE = { KeyW: 'f', ArrowUp: 'f', KeyS: 'b', ArrowDown: 'b', KeyA: 'l', KeyD: 'r', ArrowLeft: 'tl', ArrowRight: 'tr', KeyQ: 'tl', KeyE: 'tr' };
  addEventListener('keydown', e => { if (e.ctrlKey || e.metaKey || e.altKey) return; const k = MOVE[e.code]; if (!k || /Arrow/.test(e.code) && e.target.closest?.('[role=radiogroup]')) return; e.preventDefault(); halt(); keys.add(k); });
  addEventListener('keyup', e => keys.delete(MOVE[e.code])); addEventListener('blur', () => keys.clear());

  /* 點地板：沿視線在平面圖上前進，碰到牆就停在牆前，再走到那附近站得下的地方 */
  function tap(cx, cy) {
    const b = canvas.getBoundingClientRect(), nx = (cx - b.left) / b.width * 2 - 1, ny = 1 - (cy - b.top) / b.height * 2, t = Math.tan(cam.fov * DEG / 2), a = cam.aspect, sp = Math.sin(me.pitch), cp = Math.cos(me.pitch), X = nx * t * a, Y = ny * t;
    const fy = cp * Y + sp, fz = cp - sp * Y, sy = Math.sin(me.yaw), cy2 = Math.cos(me.yaw), dx = sy * fz + cy2 * X, dz = -cy2 * fz + sy * X, l = Math.hypot(dx, dz), far = fy < -.03 ? Math.min(9, me.h / -fy * l) : 4; let d = 0; while (d < far && !wall(me.x + dx / l * (d + .05), me.z + dz / l * (d + .05))) d += .05;
    const p = route([me.x, me.z], [me.x + dx / l * d, me.z + dz / l * d]); halt(); if (p) { setPath(p); onMark(...p.at(-1)); }
  }

  /* ── 自動導覽：走到每一站，停下來慢慢看 ── */
  function play(stops, k = 0, onStep = () => { }) { halt(); tour = { stops, k, t: 0, onStep }; zoom = 1; visit(); }
  /* 怕動畫的人不要被帶著滑行，直接換到下一站 */
  function visit() { const s = tour.stops[tour.k]; if (still) put(s.x, s.z, s.yaw, s.pitch); else setPath(route([me.x, me.z], [s.x, s.z])); tour.onStep(s, tour.k); }
  const ease = (a, b, dt, r) => a + (b - a) * (1 - Math.exp(-dt * r));

  function step(dt) {
    dt = Math.min(dt, .05); const drive = [(keys.has('r') ? 1 : 0) - (keys.has('l') ? 1 : 0), (keys.has('f') ? 1 : 0) - (keys.has('b') ? 1 : 0)], l = Math.hypot(...drive) || 1, sp = 1.7;
    me.yaw += ((keys.has('tr') ? 1 : 0) - (keys.has('tl') ? 1 : 0)) * dt * 1.5; if (!drag) { me.yaw += turn.yaw * dt; me.pitch = clamp(me.pitch + turn.pitch * dt, -1.2, 1.1); const f = still ? 0 : Math.exp(-dt * 7); turn.yaw *= f; turn.pitch *= f; }
    let moving = false;
    if (path) {
      /* 導覽時看著前方走，要回頭就先轉身、腳步放慢，最後一公尺轉向這一站的視角 */
      const left = len - along, s = tour?.stops[tour.k], q = tour && pointAt(Math.min(len, along + .9)), face = !tour ? 0 : left < 1 || Math.hypot(q[0] - me.x, q[1] - me.z) < .05 ? s.yaw : Math.atan2(q[0] - me.x, me.z - q[1]);
      const top = tour ? .85 : Math.min(2.6, 1.1 + len * .28), v = Math.min(top, .25 + along * 2.4, .16 + left * 1.7) * (tour && left >= 1 ? .2 + .8 * Math.max(0, Math.cos(face - me.yaw)) : 1); along += v * dt; moving = true; const p = pointAt(along); me.x = p[0]; me.z = p[1];
      if (tour) { me.yaw += clamp(wrap(face - me.yaw), -.7, .7) * (1 - Math.exp(-dt * 1.7)); me.pitch = ease(me.pitch, left < 1.2 ? s.pitch : -.06, dt, 1.4); }
      if (along >= len) setPath(null);
    } else {
      const s = Math.sin(me.yaw), c = Math.cos(me.yaw), tx = (c * drive[0] + s * drive[1]) / l * sp, tz = (s * drive[0] - c * drive[1]) / l * sp; vel[0] = ease(vel[0], tx, dt, 9); vel[1] = ease(vel[1], tz, dt, 9);
      if (Math.hypot(...vel) > .01) moving = shift(vel[0] * dt, vel[1] * dt);
      if (tour) { const s = tour.stops[tour.k]; tour.t += dt; const a = still ? 0 : Math.sin(clamp(tour.t / s.hold, 0, 1) * PI * 2) * (s.pan ?? .16); me.yaw += clamp(wrap(s.yaw + a - me.yaw), -.6, .6) * (1 - Math.exp(-dt * 1.6)); me.pitch = ease(me.pitch, s.pitch, dt, 1.2); if (tour.t > s.hold) { tour.k++; tour.t = 0; if (tour.k < tour.stops.length) visit(); else halt(); } }
    }
    const a = cam.aspect, hf = a > 1 ? 80 : 58, vf = clamp(2 * Math.atan(Math.tan(hf * DEG / 2) / a) / DEG, 40, 74) * zoom; me.fov = me.fov ? ease(me.fov, vf, dt, 10) : vf;
    bob = ease(bob, moving && !still ? 1 : 0, dt, 5); cam.position.set(me.x, me.h + Math.sin(performance.now() * .0085) * .0045 * bob, me.z); cam.rotation.set(me.pitch, -me.yaw, 0); if (Math.abs(cam.fov - me.fov) > .01) { cam.fov = me.fov; cam.updateProjectionMatrix(); }
    /* 畫面有沒有在動：沒動時手機可以少畫幾張 */
    return moving || !!tour || ptr.size + keys.size > 0 || Math.abs(turn.yaw) + Math.abs(turn.pitch) > .001 || Math.abs(me.fov - vf) > .05;
  }
  return { me, step, put, play, halt, route, room, cells, NX, NY, get touring() { return !!tour; }, get walking() { return !!path; } };
}
