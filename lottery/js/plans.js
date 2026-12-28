// 建議號碼的六個方案：只影響怎麼挑，每組號碼中獎機率都一樣。只有網頁用；少人選的算法在 pick.js。
import { sample } from './math.js?v=e245cb781e32710f';
import { suggest } from './pick.js?v=e245cb781e32710f';

export const RECENT = 50; // 近期常開、很久沒開看最近幾期
export const POOL = 12, POOL_EXTRA = 3; // 從排在前面的幾個裡抽；威力彩第二區另外算
export const MAX_LUCKY = 5;
export const NEEDS_DRAWS = new Set(['hot', 'cold']);

export const PLANS = {
  few: { name: '少人選', note: '從較少人買的組合裡抽，只影響中頭獎時幾個人分。' },
  random: { name: '全部隨機', note: '每個號碼機會相同，和電腦選號一樣。' },
  hot: { name: '近期常開', note: `從最近 ${RECENT} 期最常開的 ${POOL} 個裡抽。` },
  cold: { name: '很久沒開', note: `從最久沒開的 ${POOL} 個裡抽。` },
  even: { name: '平均分散', note: '由小到大分成 6 段，各抽 1 個，奇數偶數各 3 個。' },
  lucky: { name: '幸運號碼', note: '保留你選的號碼，其餘隨機補滿。' },
};

/** b 是不是 a 的下一期；期別每年從 1 起。 */
export const follows = (a, b) => b.period === a.period + 1 || (Math.floor(b.period / 1e6) === Math.floor(a.period / 1e6) + 1 && b.period % 1e6 === 1);

/** 最近 50 期，由舊到新；期數不夠或中間缺期就回傳 null，不拿不完整的資料統計。 */
export function recentDraws(draws) {
  const list = draws.slice(-RECENT);
  return list.length === RECENT && list.every((d, i) => !i || follows(list[i - 1], d)) ? list : null;
}

/** 每個號碼開出幾次（第 0 格不用）。of 從一期取出要算的號碼。 */
export function counts(draws, max, of) {
  const out = Array(max + 1).fill(0);
  for (const d of draws) for (const n of of(d)) out[n]++;
  return out;
}
/** 每個號碼連續幾期沒開；這些期都沒開過就是全部期數。 */
export function gaps(draws, max, of) {
  const out = Array(max + 1).fill(draws.length);
  draws.forEach((d, i) => { for (const n of of(d)) out[n] = draws.length - 1 - i; });
  return out;
}

function shuffle(rand, list) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [out[i], out[j]] = [out[j], out[i]]; }
  return out;
}
/** 分數最高的 size 個號碼；同分的先洗牌再排，誰擠進最後幾名每次隨機。 */
export function top(rand, scores, size) {
  return shuffle(rand, [...scores.keys()].slice(1)).sort((a, b) => scores[b] - scores[a]).slice(0, size);
}

const ascending = list => list.sort((a, b) => a - b);

function evenMain(rand, max) {
  const edge = i => Math.floor((i * max) / 6);
  for (;;) {
    const main = Array.from({ length: 6 }, (_, i) => edge(i) + 1 + Math.floor(rand() * (edge(i + 1) - edge(i))));
    if (main.filter(n => n % 2).length === 3) return main;
  }
}

/**
 * 照方案產生一組 { main, extra }，不會和 last 一樣。
 * draws：最近 50 期（近期常開、很久沒開才要）；lucky：{ main, extra }；popularity：少人選的人氣資料。
 */
export function suggestPlan(plan, game, { popularity, draws, lucky, last = null, rand = Math.random }) {
  if (plan === 'few') return suggest(game, popularity, last, rand);
  const any = () => (game.extraMax ? 1 + Math.floor(rand() * game.extraMax) : null);
  const ranked = (of, max, size) => top(rand, (plan === 'hot' ? counts : gaps)(draws, max, of), size);
  const make = {
    random: () => ({ main: sample(rand, game.max, 6), extra: any() }),
    even: () => ({ main: evenMain(rand, game.max), extra: any() }),
    lucky: () => {
      const rest = Array.from({ length: game.max }, (_, i) => i + 1).filter(n => !lucky.main.includes(n));
      return { main: ascending([...lucky.main, ...shuffle(rand, rest).slice(0, 6 - lucky.main.length)]), extra: lucky.extra ?? any() };
    },
    hot: () => ({
      main: ascending(shuffle(rand, ranked(d => d.main, game.max, POOL)).slice(0, 6)),
      extra: game.extraMax ? shuffle(rand, ranked(d => [d.extra], game.extraMax, POOL_EXTRA))[0] : null,
    }),
  };
  make.cold = make.hot;
  for (;;) { const t = make[plan](); if (t.main.join() !== last?.main.join()) return t; }
}
