// 組合數與抽號，網頁和命令列（lib/math.mjs）共用。

export function comb(n, k) {
  if (k < 0 || k > n) return 0;
  k = Math.min(k, n - k);
  let r = 1;
  for (let i = 1; i <= k; i++) r = (r * (n - k + i)) / i;
  return Math.round(r);
}

// 可重現的亂數：同一個字串種子永遠得到同一串亂數
export function hash32(str) {
  let h = 2166136261;
  for (const ch of str) {
    h ^= ch.codePointAt(0);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function rng(seed) {
  let a = typeof seed === 'string' ? hash32(seed) : seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// 從 1..max 隨機取 k 個不重複號碼，由小到大
export function sample(rand, max, k) {
  const set = new Set();
  while (set.size < k) set.add(1 + Math.floor(rand() * max));
  return [...set].sort((a, b) => a - b);
}
