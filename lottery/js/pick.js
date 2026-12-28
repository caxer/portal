// 少人選的組合怎麼挑，網頁和命令列（lib/popularity.mjs）共用。只影響中獎時幾個人分，不影響中獎機率。
import { sample } from './math.js?v=e1343154bf06d762';

export const LOW = 31; // 生日號碼的上限
export const QUANTILE = 0.02; // 建議號碼從人氣最低的 2% 組合裡隨機挑

// 回傳 S（由小到大）→ 人氣分，越低越少人選。s[v] 是號碼 v 的人氣，consec 是每組連號、lowq 是生日號碼個數偏離平均的影響
export function comboScorer({ max, s, center = 0, consec, lowq }) {
  const expLow = (6 * Math.min(LOW, max)) / max;
  return S => {
    let p = -center;
    let low = 0;
    S.forEach((v, i) => {
      p += s[v];
      if (i > 0 && v === S[i - 1] + 1) p += consec;
      if (v <= LOW) low++;
    });
    return p + lowq * (low - expLow) ** 2;
  };
}

// 隨機抽 count 組，人氣最低 2% 的分界
export function thresholdOf(rand, max, score, count) {
  const dist = Array.from({ length: count }, () => score(sample(rand, max, 6))).sort((a, b) => a - b);
  return dist[Math.floor(dist.length * QUANTILE)];
}

// 有 3 個以上連號、或 6 個號碼等差的組合不選：這類圖形很多人買，模型看不出來
export function patterned(S) {
  let run = 1;
  for (let i = 1; i < S.length; i++) {
    run = S[i] === S[i - 1] + 1 ? run + 1 : 1;
    if (run >= 3) return true;
  }
  return S.every((v, i) => i < 2 || v - S[i - 1] === S[1] - S[0]);
}

export function pickCombo({ rand, max, score, threshold, avoid = () => false }) {
  for (;;) {
    const S = sample(rand, max, 6);
    if (score(S) <= threshold && !patterned(S) && !avoid(S.join(','))) return S;
  }
}

// 網頁的建議號碼：data 是 popularity-data.js 裡這種彩券的那一份，last 是上一組（換一組時不要一樣）
export function suggest(game, data, last = null, rand = Math.random) {
  const score = comboScorer({ max: game.max, s: [0, ...data.beta], consec: data.consec, lowq: data.lowq });
  const main = pickCombo({ rand, max: game.max, score, threshold: data.threshold, avoid: key => key === last?.main.join(',') });
  return { main, extra: data.extra };
}
