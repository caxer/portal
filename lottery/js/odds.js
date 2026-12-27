// 中獎機率的算法與寫法，網頁和命令列（lib/odds.mjs）共用。

// 買 tickets 注不同的號碼，至少一注中到 min 元以上的機率
export function chance(table, min, tickets = 1) {
  const p = table.filter(t => t.prize >= min).reduce((s, t) => s + t.p, 0);
  return 1 - (1 - p) ** tickets;
}

// 一注中任何獎的精確機率
export const anyPrize = game => chance(game.tiers.map(t => ({ p: t.p, prize: 1 })), 1);

// 1/8.5、1/14,304 這種寫法
export const odds = p => `1/${(1 / p).toLocaleString('en-US', { maximumFractionDigits: 1 / p < 100 ? 1 : 0 })}`;
