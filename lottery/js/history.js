// 歷年開獎與一組號碼的歷史回測。舊的期數在 history-data.js，之後的由網頁讀台彩補上；只說過去會中幾次，和以後的機率無關。
import { ymd } from './draws.js?v=e245cb781e32710f';
import { judge } from './games.js?v=e245cb781e32710f';
import { HISTORY } from './history-data.js?v=e245cb781e32710f';
import { follows } from './plans.js?v=e245cb781e32710f';

/** 資料檔裡一個字代表 0–61。 */
export const DIGITS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
/** 一期 8 個字：離上一期幾天、6 個號碼、特別號或第二區。期別每年從 1 起連號，由日期推得。 */
export function decode({ start, draws }) {
  const text = draws.join(''), day = new Date(`${start}T00:00:00`), out = [];
  for (let i = 0; i < text.length; i += 8) {
    const [gap, ...nums] = Array.from(text.slice(i, i + 8), c => DIGITS.indexOf(c));
    day.setDate(day.getDate() + gap);
    const year = day.getFullYear() - 1911, last = out.at(-1)?.period;
    out.push({ period: last && Math.floor(last / 1e6) === year ? last + 1 : year * 1e6 + 1, date: ymd(day), main: nums.slice(0, 6), extra: nums[6] });
  }
  return out;
}

const decoded = {};
export const oldDraws = game => (decoded[game.id] ??= decode(HISTORY[game.id]));

/** 資料檔接上後來讀到的期數；中間缺期就停在缺的前一期，不跳過去算。 */
export function timeline(old, later) {
  const out = [...old];
  for (const d of [...later].sort((a, b) => a.period - b.period)) {
    if (d.period <= out.at(-1).period) continue;
    if (!follows(out.at(-1), d)) break;
    out.push(d);
  }
  return out;
}

/** 這組號碼如果每期都買：中幾次、各獎項幾次（由大獎到小獎，沒中的不列）。整段都用現在的獎項規則。 */
export function backtest(game, ticket, draws) {
  const counts = new Map();
  for (const d of draws) { const { tier } = judge(game, ticket, d); if (tier) counts.set(tier, (counts.get(tier) ?? 0) + 1); }
  const tiers = game.tiers.filter(t => counts.has(t)).map(t => ({ name: t.name, count: counts.get(t) })), times = tiers.reduce((n, t) => n + t.count, 0);
  return { times, tiers, total: draws.length, rate: times / draws.length, from: draws[0], to: draws.at(-1) };
}
