/* 遊戲規則：抽藏點、計時、紀錄。不碰畫面。 */
export const COUNT = 10;
/* 眼睛離地幾公尺：蹲下、站著、跳到最高 */
export const EYES = { low: .45, stand: 1.52, high: 2.12 };
/* 牆上的小木盒：內寬、內深、板厚、盒緣比方塊頂高多少。盒緣要比站著的眼睛高 */
export const BOX = { w: .18, d: .12, t: .012, lip: .008 };
/* 牆上的小櫃：外寬、外高、外深、板厚。罩子：底半徑、高 */
export const CUPBOARD = { w: .26, h: .24, d: .17, t: .014 }, COVER = { r: .088, h: .17 };
/* 每局從玄關開始（公尺，朝向 0 是平面圖上方） */
export const START = { x: 7, z: 11.65, yaw: -Math.PI * .47, pitch: -.06 };

/** 每局抽幾個：蹲下、跳起來看木盒、開小櫃、推倒罩子 */
export const MIX = { low: 3, high: 2, door: 2, knock: 3 };
/** 照 MIX 抽；同一間最多 2 個，才會每一間都要找 */
export function draw(spots, random = Math.random) {
  const list = [...spots], rooms = {}, left = { ...MIX }, out = [];
  for (let k = list.length - 1; k > 0; k--) { const j = Math.floor(random() * (k + 1)); [list[k], list[j]] = [list[j], list[k]]; }
  for (const s of list.sort((a, b) => MIX[a.pose] - MIX[b.pose])) if (left[s.pose] && (rooms[s.room] ?? 0) < 2) { left[s.pose]--; rooms[s.room] = (rooms[s.room] ?? 0) + 1; out.push(s); }
  return out;
}

/** 0:05.3、12:34.5；無條件捨去到 0.1 秒 */
export const clock = ms => { const d = Math.floor(ms / 100); return `${Math.floor(d / 600)}:${String(Math.floor(d / 10) % 60).padStart(2, '0')}.${d % 10}`; };

/** 蹲下和跳。step 回傳這一刻眼睛的高度；跳起來會在最高點停一下，才來得及看和點。top 是頭上能到多高（門框比較低） */
export function createBody(still = false) {
  const UP = .3, HOLD = 1.6, DOWN = .4; let h = EYES.stand, low = false, air = -1, from = h, limit = 9; const ease = t => t * t * (3 - 2 * t);
  return {
    get low() { return low; }, get flying() { return air >= 0; },
    crouch(on = !low) { low = on; if (on) air = -1; }, jump() { if (air >= 0) return; low = false; air = 0; from = h; }, reset() { h = EYES.stand; low = false; air = -1; },
    step(dt, top = 9) {
      if (air >= 0) { air += dt; const k = air < UP ? ease(air / UP) : air < UP + HOLD ? 1 : ease(Math.max(0, 1 - (air - UP - HOLD) / DOWN)); const base = air < UP ? from : EYES.stand; h = still ? (k > .5 ? EYES.high : EYES.stand) : base + (EYES.high - base) * k; if (air >= UP + HOLD + DOWN) { air = -1; h = EYES.stand; } }
      else { const to = low ? EYES.low : EYES.stand; h = still || Math.abs(to - h) < .003 ? to : h + (to - h) * (1 - Math.exp(-dt * 10)); }
      limit = top < limit ? top : Math.min(top, limit + dt * 1.5); return Math.min(h, limit);
    },
  };
}

/** 滑鼠轉頭，dx、dy 是滑鼠移動幾個像素：往右移往右看，往上移往上看，抬頭低頭有極限。Windows 的 Chrome 偶爾會多送一次幾百像素的假移動，比前一次大太多就不算，畫面才不會突然甩開 */
export function createLook(turn = .0022) {
  let pace = 0;
  return (me, dx, dy) => { const size = Math.hypot(dx, dy), fake = size > 300 && size > pace * 6; pace = size; if (fake) return; me.yaw += dx * turn; me.pitch = Math.max(-1.2, Math.min(1.1, me.pitch - dy * turn)); };
}

/** 一局。時間都用毫秒，now 由外面給；離開畫面時 pause，回來 resume，中間不算 */
export function createRound(now) {
  let from = now, held = null; const finds = [], elapsed = t => (held ?? t) - from;
  return {
    finds, elapsed,
    pause(t) { held ??= t; }, resume(t) { if (held !== null) { from += t - held; held = null; } },
    find(room, t) { finds.push({ room, at: elapsed(t) }); return finds.at(-1); },
    get done() { return finds.length === COUNT; }, get total() { return finds.at(-1)?.at ?? 0; },
  };
}

/** 紀錄只存在這台裝置：最佳一局、玩完幾局、最近 5 局 */
const KEY = 'hunt.records.v1', EMPTY = { best: null, count: 0, recent: [] };
export function readRecords(store) {
  try { const r = JSON.parse(store.getItem(KEY)); if (r && Number.isInteger(r.count) && Array.isArray(r.recent) && (r.best === null || r.best.total > 0)) return r; } catch { /* 沒有或壞掉就當作沒玩過 */ }
  return EMPTY;
}
export function saveRecord(store, round, date = Date.now()) {
  const old = readRecords(store), game = { date, total: round.total, finds: round.finds }, best = !old.best || game.total < old.best.total;
  const next = { best: best ? game : old.best, count: old.count + 1, recent: [game, ...old.recent].slice(0, 5) };
  try { store.setItem(KEY, JSON.stringify(next)); } catch { /* 私密瀏覽存不進去，這一局照樣顯示 */ }
  return { ...next, isBest: best, before: old.best };
}
