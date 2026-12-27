// 網頁和命令列（lib/games.mjs）共用這一份。
// 兩種彩券的規則：號碼範圍、每注價格、開獎日、各獎級的中獎條件與機率、台彩 API 的欄位名稱。
import { comb } from './math.js?v=00d77cdbf72e23a2';

// 每個獎級：k 是中幾個一般號碼；s 是有沒有也中特別號（大樂透）或第二區（威力彩），null 表示不論
const tier = (key, name, k, s) => ({ key, name, k, s });

// 大樂透一注選 6 個號碼；開 6 個一般號碼，再從剩下 43 個開 1 個特別號
function lotto649Prob(k, s) {
  const all = comb(49, 6);
  if (s === null) return (comb(6, k) * comb(43, 6 - k)) / all;
  return s ? (comb(6, k) * comb(42, 5 - k)) / all : (comb(6, k) * comb(42, 6 - k)) / all;
}

// 威力彩一注選第一區 6 個（1–38）加第二區 1 個（1–8）
const superLotto638Prob = (k, s) => ((comb(6, k) * comb(32, 6 - k)) / comb(38, 6)) * (s ? 1 / 8 : 7 / 8);

export const GAMES = {
  lotto649: {
    id: 'lotto649',
    name: '大樂透',
    api: 'Lotto649Result',
    resKey: 'lotto649Res',
    apiKey: key => `${key}Assign`,
    start: '2007-01',
    price: 50,
    guarantee: 1e8, // 頭獎保證金額，多人中獎時平分
    max: 49,
    extraMax: 0, // 特別號由開獎決定，買的人不選
    extraName: '特別號',
    weekdays: [2, 5],
    // 冷門度模型看的獎級：只看一般號碼、中獎注數最多的那一級
    baseTier: 'normal',
    tiers: [
      tier('jackpot', '頭獎', 6, null),
      tier('second', '貳獎', 5, true),
      tier('third', '參獎', 5, false),
      tier('fourth', '肆獎', 4, true),
      tier('fifth', '伍獎', 4, false),
      tier('sixth', '陸獎', 3, true),
      tier('seventh', '柒獎', 2, true),
      tier('normal', '普獎', 3, false),
    ].map(t => ({ ...t, p: lotto649Prob(t.k, t.s) })),
  },
  superlotto638: {
    id: 'superlotto638',
    name: '威力彩',
    api: 'SuperLotto638Result',
    resKey: 'superLotto638Res',
    apiKey: key => `super638${key[0].toUpperCase()}${key.slice(1)}Assign`,
    start: '2008-01',
    price: 100,
    guarantee: 2e8,
    max: 38,
    extraMax: 8,
    extraName: '第二區',
    weekdays: [1, 4],
    baseTier: 'ninth',
    tiers: [
      tier('jackpot', '頭獎', 6, true),
      tier('second', '貳獎', 6, false),
      tier('third', '參獎', 5, true),
      tier('fourth', '肆獎', 5, false),
      tier('fifth', '伍獎', 4, true),
      tier('sixth', '陸獎', 4, false),
      tier('seventh', '柒獎', 3, true),
      tier('eighth', '捌獎', 2, true),
      tier('ninth', '玖獎', 3, false),
      tier('normal', '普獎', 1, true),
    ].map(t => ({ ...t, p: superLotto638Prob(t.k, t.s) })),
  },
};

// 一注號碼對上一期開獎：中幾個、有沒有中特別號或第二區、對到哪個獎級
export function judge(game, ticket, draw) {
  const k = ticket.main.filter(n => draw.main.includes(n)).length;
  const s = game.extraMax ? ticket.extra === draw.extra : ticket.main.includes(draw.extra);
  const t = game.tiers.find(x => x.k === k && (x.s === null || x.s === s)) ?? null;
  return { k, s, tier: t };
}
