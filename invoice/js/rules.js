// 統一發票的期別、領獎期限、判獎與號碼檢查；不碰畫面。獎別與期限依「統一發票給獎辦法」第 3、6、8 條，出處見 README。
export const PRIZES = [
  { id: 'special', name: '特別獎', money: '1,000 萬元', rule: '8 碼和特別獎號碼全部相同' },
  { id: 'grand', name: '特獎', money: '200 萬元', rule: '8 碼和特獎號碼全部相同' },
  { id: 'first8', name: '頭獎', money: '20 萬元', rule: '8 碼和頭獎號碼全部相同' },
  { id: 'first7', name: '二獎', money: '4 萬元', rule: '末 7 碼和頭獎號碼相同' },
  { id: 'first6', name: '三獎', money: '1 萬元', rule: '末 6 碼和頭獎號碼相同' },
  { id: 'first5', name: '四獎', money: '4,000 元', rule: '末 5 碼和頭獎號碼相同' },
  { id: 'first4', name: '五獎', money: '1,000 元', rule: '末 4 碼和頭獎號碼相同' },
  { id: 'first3', name: '六獎', money: '200 元', rule: '末 3 碼和頭獎號碼相同' },
];
const prize = id => PRIZES.find(prize => prize.id === id);

/* ---------- 期別：用從西元 0 年起算的月數，跨年不用另外處理 ---------- */
const roc = month => Math.floor(month / 12) - 1911, of = month => month % 12 + 1;
const day = (month, date) => ({ year: roc(month), month: of(month), date });
/** 單數月 25 日開出前兩個月的號碼，次月 6 日起三個月內領獎。draw 是開獎的那個月。 */
function periodDrawn(draw) {
  const start = draw - 2;
  return { id: `${roc(start)}${String(of(start)).padStart(2, '0')}`, year: roc(start), months: [of(start), of(start + 1)], draw: day(draw, 25), from: day(draw + 1, 6), to: day(draw + 4, 5) };
}
const taipei = now => new Date(+now + 8 * 3600_000);
/** 最近開出的兩期（新的在前）和下一期。官方當天下午 2 點前後才公布，之前還算上一期。 */
export function periods(now = Date.now()) {
  const time = taipei(now), month = time.getUTCFullYear() * 12 + time.getUTCMonth();
  let draw = month - month % 2;
  if (draw === month && time.getUTCDate() * 24 + time.getUTCHours() < 25 * 24 + 14) draw -= 2;
  return { recent: [periodDrawn(draw), periodDrawn(draw - 2)], next: periodDrawn(draw + 2) };
}
const order = ({ year, month, date }) => year * 10000 + month * 100 + date;
/** 'soon' 還沒開始領、'open' 可以領、'over' 過期 */
export function claimState(period, now = Date.now()) {
  const time = taipei(now), today = order({ year: time.getUTCFullYear() - 1911, month: time.getUTCMonth() + 1, date: time.getUTCDate() });
  return today < order(period.from) ? 'soon' : today > order(period.to) ? 'over' : 'open';
}

/* ---------- 掃描：電子發票證明聯左邊的 QR code ---------- */
/** 只取字軌號碼（10 碼）和開立日期（民國 7 碼），其他欄位只用來確認格式，不回傳。欄位見 README。 */
export function parseScan(text) {
  text = String(text);
  if (text.startsWith('**')) return { kind: 'right' };
  // 字軌號碼、日期、隨機碼 4、銷售額 8 與總計額 8（十六進位）、買方與賣方統編各 8
  const [, track, code, year, month, date] = text.match(/^([A-Z]{2})(\d{8})(\d{3})(\d{2})(\d{2})\d{4}[\dA-F]{16}\d{16}/i) ?? [];
  if (!track) return { kind: /^[A-Z]{2}\d{8}/i.test(text) ? 'broken' : 'other' };
  const real = new Date(Date.UTC(Number(year) + 1911, month - 1, Number(date)));
  if (real.getUTCMonth() !== month - 1 || real.getUTCDate() !== Number(date)) return { kind: 'broken' };
  const start = (Number(year) + 1911) * 12 + Number(month) - 1;
  return { kind: 'invoice', track: track.toUpperCase(), code, period: periodDrawn(start - start % 2 + 2) };
}
/** 和目前最近兩期比：'ready' 可以對、'soon' 還沒開獎、'old' 過了領獎期限 */
export const scanState = ({ id }, recent) => recent.some(period => period.id === id) ? 'ready' : Number(id) > Number(recent[0].id) ? 'soon' : 'old';

/* ---------- 中獎號碼：官方增開特獎、頭獎時組數會變，不寫死 ---------- */
const LIMITS = { special: [1, 1], grand: [1, 3], first: [3, 10] }; // 統一發票給獎辦法第 3 條的組數上限
export const isNumber = text => typeof text === 'string' && /^\d{8}$/.test(text);
/** 一期的號碼：組數、8 碼、不重複；不對就回傳 null。 */
function readPeriod(period) {
  const numbers = {}, all = [];
  for (const [key, [least, most]] of Object.entries(LIMITS)) { const list = period?.[key]; if (!Array.isArray(list) || list.length < least || list.length > most) return null; numbers[key] = [...list]; all.push(...list); }
  return all.every(isNumber) && new Set(all).size === all.length ? numbers : null;
}
/** 號碼檔（內建、快取、網路上的同一種格式）：期別要連續、新的在前，有一處不對整份不用。回傳 { checked, periods: { 期別: 號碼 } } 或 null。 */
export function readFeed(feed) {
  const list = feed?.periods; if (!/^20\d\d-\d\d-\d\d$/.test(feed?.checked) || !Array.isArray(list) || list.length < 2 || list.length > 24) return null;
  const found = {}; let last;
  for (const period of list) {
    const [, year, month] = String(period?.id).match(/^(\d{3})(0[13579]|11)$/) ?? [], at = Number(year) * 12 + Number(month), numbers = readPeriod(period);
    if (!year || !numbers || last && (last.at !== at + 2 || last.text === JSON.stringify(numbers))) return null;
    found[period.id] = numbers; last = { at, text: JSON.stringify(numbers) };
  }
  return { checked: feed.checked, periods: found };
}
/** 幾份號碼檔合在一起：檢查日期新的蓋過舊的。 */
export const mergeFeeds = feeds => Object.assign({}, ...feeds.map(readFeed).filter(Boolean).sort((a, b) => a.checked < b.checked ? -1 : a.checked > b.checked ? 1 : 0).map(feed => feed.periods));

/* ---------- 判獎 ---------- */
/** 末三碼：'none' 沒中；'first' 和頭獎相同，至少六獎；'exact' 只和特別獎或特獎相同，要 8 碼全中才算。 */
export function checkLast3(numbers, last3) {
  if (numbers.first.some(number => number.endsWith(last3))) return 'first';
  return [...numbers.special, ...numbers.grand].some(number => number.endsWith(last3)) ? 'exact' : 'none';
}
/** 完整 8 碼：回傳最高的一個獎（一張只能領一個），沒中回傳 null。 */
export function judge(numbers, code) {
  if (numbers.special.includes(code)) return prize('special');
  if (numbers.grand.includes(code)) return prize('grand');
  for (let length = 8; length >= 3; length--) if (numbers.first.some(number => number.slice(-length) === code.slice(-length))) return prize('first' + length);
  return null;
}
