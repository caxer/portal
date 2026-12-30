/* 介面：開始、倒數、計時、找到、結果。畫面和走動是從展示間複製來的 ../view.js、../walk.js。 */
import { COUNT, EYES, START, clock, createBody, createRound, draw, readRecords, saveRecord } from './game.js?v=5c7e3c9307811666';
import { SPOTS } from './spots.js?v=5c7e3c9307811666';

const $ = id => document.getElementById(id), canvas = $('view'), still = matchMedia('(prefers-reduced-motion:reduce)').matches, touch = matchMedia('(pointer:coarse)').matches, lite = touch || (navigator.deviceMemory ?? 8) < 4;
const body = createBody(still);
let view, walk, cubes, props, round = null, names = {}, last = 0, owe = 0, running = false, blank = true, odd = 0, dot, here = null, toastT = 0, turn = 0;

/* 每 1.5 秒量一次，跟不上每秒 40 張就降解析度；降到底還一樣慢就是省電模式鎖住張數，還原成清楚的 */
let sharp = 1, slow = 0, span = 0, shots = 0;
const fit = () => { if (!canvas.clientWidth || !canvas.clientHeight) return; view.size(canvas.clientWidth, canvas.clientHeight, Math.min(devicePixelRatio, lite ? 1.5 : 2) * sharp); blank = true; };
const keepUp = dt => {
  shots++; if ((span += dt) < 1.5) return; const pace = span / shots; span = shots = 0; if (pace < .025 || slow && sharp === 1) return;
  if (sharp > .5) { slow ||= pace; sharp = Math.max(.5, sharp * Math.max(.7, Math.sqrt(.02 / pace))); } else if (pace > slow * .9) sharp = 1; else return; fit();
};
const toast = (text, ms = 2200) => { clearTimeout(toastT); $('toast').textContent = text; $('toast').classList.add('on'); toastT = setTimeout(() => $('toast').classList.remove('on'), ms); };

/* ── 載入：按下開始才抓，第二局起不用再等 ── */
let loading = null;
const load = () => loading ??= (async () => {
  const [{ createView }, { createWalk }, { createCubes }, { createProps }, { createParts }] = await Promise.all([import('../view.js?v=5c7e3c9307811666'), import('../walk.js?v=5c7e3c9307811666'), import('./cubes.js?v=5c7e3c9307811666'), import('./props.js?v=5c7e3c9307811666'), import('./parts.js?v=5c7e3c9307811666')]);
  view = await createView(canvas, { lite, onLoad: p => { if ($('load').hidden) return; $('load').firstElementChild.style.transform = `scaleX(${p})`; $('load').setAttribute('aria-valuenow', Math.round(p * 100)); $('note').textContent = p < 1 ? `載入中 ${Math.round(p * 100)}%` : '準備光線'; } });
  /* 點方塊要比點地板先處理：這兩個 pointer 事件掛在 walk 前面，點到了就不走過去。滑鼠只拿和推，點地板也不走 */
  let down = null, caught = false;
  canvas.addEventListener('pointerdown', e => { down = down || e.button ? null : { id: e.pointerId, x: e.clientX, y: e.clientY }; if (!e.isPrimary) down = null; });
  canvas.addEventListener('pointermove', e => { if (down && e.pointerId === down.id && Math.hypot(e.clientX - down.x, e.clientY - down.y) >= (e.pointerType === 'mouse' ? 5 : 10)) down = { gone: true }; });
  canvas.addEventListener('pointercancel', () => { down = null; });
  canvas.addEventListener('pointerup', e => { const d = down; down = null; const mouse = e.pointerType === 'mouse'; caught = !!d && d.id === e.pointerId && hit(e.clientX, e.clientY, mouse ? 14 : 26, mouse) || mouse; });
  walk = createWalk({ grid: view.D.walk, cam: view.cam, canvas, still, onMark: (x, z) => { if (!caught) view.mark(x, z); } });
  canvas.addEventListener('pointerup', () => { if (caught) walk.halt(); });
  names = Object.fromEntries(view.D.rooms.map(r => [r.id, r.n])); { const parts = createParts(view); props = createProps(parts, view.zones, SPOTS, still); cubes = createCubes(view, still, parts); } plan();
  walk.put(START.x, START.z, START.yaw, START.pitch); fit(); walk.step(0); view.refresh(true); addEventListener('resize', fit);
  window.huntReady = true;
})();

/* 平面圖：找到的地方留一個點。觸控裝置沒有鍵盤，點房間可以直接過去 */
const NS = 'http://www.w3.org/2000/svg', el = (n, a, p = $('plan')) => { const e = document.createElementNS(NS, n); for (const k in a) e.setAttribute(k, a[k]); p.append(e); return e; };
function plan() {
  const D = view.D;
  for (const r of D.rooms) { const e = el('polygon', { class: 'room', points: r.p.map(p => p.join()).join(' '), ...touch && { tabindex: 0, role: 'button', 'aria-label': r.n } }), go = () => { if (round) visit(r); }; e.dataset.room = r.id; el('title', {}, e).textContent = r.n; if (!touch) continue; e.onclick = go; e.onkeydown = k => { if (k.key === 'Enter' || k.key === ' ') { k.preventDefault(); go(); } }; }
  for (const [x1, y1, x2, y2] of D.plan) el('rect', { class: 'wall', x: x1, y: y1, width: x2 - x1, height: y2 - y1 });
  el('g', { id: 'spots' }); dot = el('g', { class: 'me' }); el('path', { d: 'M0 0L-66 -118A135 135 0 0 1 66 -118Z' }, dot); el('circle', { r: 26 }, dot);
}
function visit(r) { const p = walk.route([walk.me.x, walk.me.z], r.t.map(v => v / 100))?.at(-1); if (p) { walk.halt(); walk.put(...p); view.reset(); } }
/* 頭上能到多高：門框比較低，靠近門口就壓低 */
const pub = id => /living|dining|entry/.test(id) ? 'pub' : id;
function headroom(x, z) {
  const id = view.zoneOf(x, z), { cell } = view.D.walk; if (!id) return 1.95;
  for (let k = 0; k < 8; k++) { const a = x + .2 * Math.cos(k * Math.PI / 4), b = z + .2 * Math.sin(k * Math.PI / 4), q = view.zoneOf(a, b); if (pub(q) !== pub(id) && walk.cells[Math.floor(b / cell) * walk.NX + Math.floor(a / cell)] === 0) return 1.95; }
  return 9;
}
const pose = () => $('crouch').setAttribute('aria-pressed', body.low), crouch = () => { if (round) { body.crouch(); pose(); } }, jump = () => { if (round) { body.jump(); pose(); } };
function where() {
  const m = walk.me, id = view.zoneOf(m.x, m.z); dot.setAttribute('transform', `translate(${m.x * 100} ${m.z * 100}) rotate(${m.yaw * 180 / Math.PI})`);
  if (!id || id === here) return; here = id; for (const e of $('plan').querySelectorAll('.room')) if (e.dataset.room === id) e.setAttribute('aria-current', 'true'); else e.removeAttribute('aria-current');
}

/* ── 一局 ── */
async function start() {
  const me = ++turn; round = null; $('go').disabled = true; $('restart').hidden = true;
  $('intro').hidden = false; $('result').hidden = true; if (!view) $('load').hidden = false;
  try { await load(); } catch (e) { console.error(e); return fail(!self.DecompressionStream ? '瀏覽器版本太舊，請更新後再開' : /WebGL/.test(e?.message) ? '這台裝置開不了 3D 畫面，請換一台' : '檔案沒有載完，檢查網路後再試'); }
  props.reset(); await cubes.hide(draw(SPOTS)); if (me !== turn) return;
  $('spots').replaceChildren(); $('count').textContent = `0 / ${COUNT}`; $('time').textContent = clock(0);
  body.reset(); pose(); walk.me.h = EYES.stand; walk.halt(); walk.put(START.x, START.z, START.yaw, START.pitch); $('card').hidden = true; $('stage').classList.add('on'); $('hud').hidden = false; $('restart').hidden = false; canvas.tabIndex = 0; canvas.focus({ preventScroll: true });
  fit(); view.reset(); if (!running) { running = true; last = performance.now(); requestAnimationFrame(tick); }
  for (const n of [3, 2, 1]) { $('ready').textContent = n; await new Promise(ok => setTimeout(ok, 700)); if (me !== turn) return; }
  $('ready').textContent = ''; round = createRound(performance.now()); if (document.hidden) round.pause(performance.now());
  toast(touch ? '櫃門和罩子點一下就會開、會倒' : 'WASD 走路，拖曳轉頭，滾輪蹲下和跳，點櫃門和罩子', 6000);
}
function hit(cx, cy, slack, mouse) {
  if (!round || round.done) return false; const r = canvas.getBoundingClientRect(), c = cubes.pick(cx - r.left, cy - r.top, slack); if (!c) { const p = props.pick(cx - r.left, cy - r.top); if (!p) return false; if (!props.reach(p, walk.me)) { if (mouse) toast('再走近一點'); return false; } props.use(p); navigator.vibrate?.(15); return true; }
  const f = round.find(c.spot.room, performance.now()), n = round.finds.length; cubes.take(c); navigator.vibrate?.(40);
  $('count').textContent = `${n} / ${COUNT}`; el('circle', { cx: c.spot.x * 100, cy: c.spot.z * 100, r: 22 }, $('spots')); toast(`第 ${n} 個，${names[f.room]}，${clock(f.at)}`);
  if (round.done) { $('time').textContent = clock(round.total); $('restart').hidden = true; const me = turn; setTimeout(() => { if (me === turn) finish(); }, still ? 0 : 900); }
  return true;
}
function finish() {
  const r = saveRecord(localStorage, round); $('hud').hidden = true; $('toast').classList.remove('on'); $('intro').hidden = true; $('result').hidden = false; $('card').hidden = false; canvas.tabIndex = -1;
  $('total').textContent = clock(round.total); $('medal').textContent = r.isBest ? (r.before ? `新紀錄，快了 ${clock(r.before.total - round.total)}` : '第一筆紀錄') : `最佳 ${clock(r.best.total)}`;
  $('finds').replaceChildren(...round.finds.map(f => { const li = document.createElement('li'), a = document.createElement('span'), b = document.createElement('b'); a.textContent = names[f.room]; b.textContent = clock(f.at); li.append(a, b); return li; }));
  $('go').textContent = '再玩一局'; $('go').disabled = false; $('go').focus({ preventScroll: true }); round = null;
}
function tick(t) {
  requestAnimationFrame(tick); const dt = Math.min(.1, (t - last) / 1000 || .016); last = t; if (document.hidden || !$('card').hidden) return; keepUp(dt); owe += dt;
  if (round && !round.done) $('time').textContent = clock(round.elapsed(performance.now()));
  /* 手機站著不動時隔一格畫一張，比較不燙 */
  const h = body.step(dt, headroom(walk.me.x, walk.me.z)), tall = Math.abs(h - walk.me.h) > 1e-4; walk.me.h = h;
  const pop = cubes.step(dt) | props.step(dt), move = walk.step(dt) || tall; if (!move && !pop && lite && !view.busy && (odd ^= 1) && !blank) return; view.render(owe); owe = 0; blank = false; where();
}
/* 接電話、切到別的 app 時停錶 */
document.addEventListener('visibilitychange', () => { const now = performance.now(); if (document.hidden) round?.pause(now); else round?.resume(now); });
$('crouch').onclick = crouch; $('jump').onclick = jump;
/* 滾輪往下蹲下；往上先站起來，停一下再往上滾才跳。取代 walk.js 的滾輪放大（觸控板兩指開合是 ctrlKey，照樣放大）。觸控板一次滑動是很多小事件，累積到一定的量才算 */
let rolled = 0, rolledAt = 0, rose = false;
$('stage').addEventListener('wheel', e => {
  if (e.ctrlKey || !$('card').hidden) return; e.preventDefault(); e.stopPropagation(); if (!round) return;
  if (e.timeStamp - rolledAt > 200 || e.deltaY > 0) rose = false; if (e.timeStamp - rolledAt > 200 || rolled * e.deltaY < 0) rolled = 0; rolledAt = e.timeStamp; rolled += e.deltaY * (e.deltaMode ? 33 : 1); if (Math.abs(rolled) < 30) return;
  if (rolled > 0) { if (!body.low) crouch(); } else if (body.low) { crouch(); rose = true; } else if (!rose) jump(); rolled = 0; // rose：同一次滾動只站起來，不會接著跳
}, { capture: true, passive: false });
$('go').onclick = $('restart').onclick = start;
$('hud').addEventListener('click', e => { if (e.detail) canvas.focus({ preventScroll: true }); });
{ const { best, count } = readRecords(localStorage); if (best) $('note').textContent = `最佳 ${clock(best.total)}，玩過 ${count} 局`; }
$('go').disabled = false;
if (touch) { canvas.setAttribute('aria-label', '3D 的家。拖曳轉頭，點地板走過去，點到魔術方塊就算找到'); $('plan').setAttribute('aria-label', '平面圖，點房間直接過去'); }

/* 測試用 */
export const hunt = { load, get view() { return view; }, get walk() { return walk; }, get cubes() { return cubes; }, get props() { return props; }, get round() { return round; }, body, headroom, fit };
