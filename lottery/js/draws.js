// 台灣彩券開獎資料：網址、欄位、檢查、下一期怎麼算，網頁和命令列（lib/data.mjs）共用。
export const API = 'https://api.taiwanlottery.com/TLCAPIWeB/Lottery/';

const pad = n => String(n).padStart(2, '0');
export const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const monthUrl = (game, month) => `${API}${game.api}?period&month=${month}&pageSize=31`;

// 剛開獎時號碼先出來、銷售額和中獎注數晚一點才有
export const complete = (game, rec) => rec.sellAmount > 0 && game.tiers.some(t => rec[game.apiKey(t.key)]?.winnerCount > 0);

// 只留用得到的欄位；tiers 每級存 [中獎注數, 每注獎金, 本期提撥, 上期累積]
export function parse(game, rec) {
  const nums = rec.drawNumberSize;
  const tiers = {};
  for (const t of game.tiers) {
    const a = rec[game.apiKey(t.key)];
    if (a) tiers[t.key] = [a.winnerCount, a.perPrize, a.prize, a.lastPrize];
  }
  return {
    period: rec.period,
    date: rec.lotteryDate.slice(0, 10),
    main: nums.slice(0, 6).sort((a, b) => a - b),
    extra: nums[6],
    sales: rec.sellAmount,
    tiers,
  };
}

// 單獨一期的期別、日期、號碼有沒有錯；回傳問題清單
export function drawProblems(game, d) {
  const problems = [];
  const year = Math.floor(d.period / 1e6);
  if (Number(d.date.slice(0, 4)) - 1911 !== year) problems.push(`期別年份和日期不符：${d.period} ${d.date}`);
  const set = new Set(d.main);
  if (set.size !== 6 || d.main.some(n => !(Number.isInteger(n) && n >= 1 && n <= game.max))) problems.push(`號碼有誤：${d.period} ${d.main}`);
  if (!(Number.isInteger(d.extra) && d.extra >= 1 && d.extra <= (game.extraMax || game.max))) problems.push(`${game.extraName}有誤：${d.period} ${d.extra}`);
  if (!game.extraMax && set.has(d.extra)) problems.push(`特別號和一般號碼重複：${d.period}`);
  return problems;
}

// 下一期：最後一期之後的第一個開獎日；跨年時期別從新年度第 1 期起算
export function nextDraw(game, draws) {
  const last = draws.at(-1);
  const d = new Date(`${last.date}T00:00:00`);
  do d.setDate(d.getDate() + 1);
  while (!game.weekdays.includes(d.getDay()));
  const roc = d.getFullYear() - 1911;
  const period = roc === Math.floor(last.period / 1e6) ? last.period + 1 : roc * 1e6 + 1;
  return { period, date: ymd(d) };
}

/** 網頁用：一個月的回應 → 已開獎的各期（多一個 paid：獎金公布了沒）。格式不對就丟錯，不猜。 */
export function readMonth(game, body) {
  const list = body?.rtCode === 0 ? body.content?.[game.resKey] : null;
  if (!Array.isArray(list)) throw new Error('開獎資料格式不對');
  const draws = [];
  for (const rec of list) {
    const nums = rec?.drawNumberSize;
    if (rec && (nums === null || (Array.isArray(nums) && nums.every(n => !n)))) continue; // 列出來了但還沒開獎
    if (!Array.isArray(nums) || nums.length !== 7 || !Number.isInteger(rec.period) || !/^\d{4}-\d\d-\d\d/.test(rec.lotteryDate)) throw new Error('開獎資料格式不對');
    const draw = parse(game, rec);
    const [problem] = drawProblems(game, draw);
    if (problem) throw new Error(problem);
    draws.push({ ...draw, paid: complete(game, rec) });
  }
  return draws;
}

/** 台灣現在的日期 YYYY-MM-DD（手機不在台灣時區也一樣）。 */
export const taipeiDay = (now = new Date()) => ymd(new Date(now.getTime() + (now.getTimezoneOffset() + 480) * 60000));

const addMonth = (month, step) => {
  const [y, m] = month.split('-').map(Number);
  return ymd(new Date(y, m - 1 + step, 1)).slice(0, 7);
};

/** 要讀哪些月份：這個月、上個月，加上存著的號碼那一期前後（預定在月底的可能延到下個月開）。 */
export function monthsFor(today, dates = []) {
  const now = today.slice(0, 7);
  const months = new Set([addMonth(now, -1), now]);
  for (const date of dates) for (const m of [date.slice(0, 7), addMonth(date.slice(0, 7), 1)]) if (m < now) months.add(m);
  return [...months].sort();
}

/** 從 date 那個月到這個月的每個月份。 */
export function monthsSince(date, today) {
  const out = [];
  for (let month = date.slice(0, 7); month <= today.slice(0, 7); month = addMonth(month, 1)) out.push(month);
  return out;
}

/** 從台灣彩券讀這幾個月；任何一個月讀不到就整個算失敗，免得少了幾期還當成最新。 */
export async function fetchDraws(game, months, timeout = 10000) {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), timeout);
  try {
    const lists = await Promise.all(months.map(async month => {
      const res = await fetch(monthUrl(game, month), { signal: stop.signal, cache: 'no-store', credentials: 'omit' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return readMonth(game, await res.json());
    }));
    const draws = [...new Map(lists.flat().map(d => [d.period, d])).values()].sort((a, b) => a.period - b.period);
    if (!draws.length) throw new Error('沒有任何一期開獎資料');
    if (draws.some((d, i) => i && d.date <= draws[i - 1].date)) throw new Error('開獎日期順序不對');
    return draws;
  } finally {
    stop.abort();
    clearTimeout(timer);
  }
}
