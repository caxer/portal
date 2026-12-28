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

/* ---------- 中獎號碼：特別獎 1 組、特獎 1 組、頭獎 3 組 ---------- */
export const validNumbers = numbers => Boolean(numbers) && [numbers.special, numbers.grand].every(isNumber) && Array.isArray(numbers.first) && numbers.first.length === 3 && numbers.first.every(isNumber)
  && new Set([numbers.special, numbers.grand, ...numbers.first]).size === 5;
export const isNumber = text => typeof text === 'string' && /^\d{8}$/.test(text);

/** 從官方頁複製的整段文字找出五組號碼；回傳 { numbers } 或 { error }。認得出期別時，要和正在輸入的這期相同。 */
export function parsePaste(text, period) {
  const plain = String(text).normalize('NFKC');
  const found = [...new Set([...plain.matchAll(/(?<!\d)(\d{5})[ \t]{0,3}(\d{3})(?!\d)/g)].map(match => match[1] + match[2]))];
  const claim = plain.match(/領獎期間自\s*(\d{3})\s*年\s*(\d{1,2})\s*月/), titles = [...new Set([...plain.matchAll(/(\d{3})\s*年\s*(\d{1,2})\s*[~-]\s*\d{1,2}\s*月/g)].map(match => match[1] + match[2].padStart(2, '0')))];
  const wrong = claim ? Number(claim[1]) !== period.from.year || Number(claim[2]) !== period.from.month : titles.length === 1 && titles[0] !== period.id;
  if (wrong) return { error: '貼上的是另一期的號碼，請換到對應的期別再貼。' };
  if (found.length !== 5) return { error: found.length > 5 ? '貼上的號碼超過 5 組，請只複製同一期，或逐格輸入。' : `只找到 ${found.length} 組 8 碼號碼，要有 5 組。` };
  return { numbers: { special: found[0], grand: found[1], first: found.slice(2) } };
}

/* ---------- 判獎 ---------- */
/** 末三碼：'none' 沒中；'first' 和頭獎相同，至少六獎；'exact' 只和特別獎或特獎相同，要 8 碼全中才算。 */
export function checkLast3(numbers, last3) {
  if (numbers.first.some(number => number.endsWith(last3))) return 'first';
  return [numbers.special, numbers.grand].some(number => number.endsWith(last3)) ? 'exact' : 'none';
}
/** 完整 8 碼：回傳最高的一個獎（一張只能領一個），沒中回傳 null。 */
export function judge(numbers, code) {
  if (code === numbers.special) return prize('special');
  if (code === numbers.grand) return prize('grand');
  for (let length = 8; length >= 3; length--) if (numbers.first.some(number => number.slice(-length) === code.slice(-length))) return prize('first' + length);
  return null;
}
