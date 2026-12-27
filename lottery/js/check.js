// 對獎：一組存著的號碼對上官方開獎資料。沒開獎、查不到、獎金沒公布都分開講，不猜。
import { judge } from './games.js?v=00d77cdbf72e23a2';

/** 這一獎每注多少：ok 有金額、none 當期沒有人中、unknown 還沒公布。 */
export function prizeFor(draw, tierKey) {
  const t = draw.paid && draw.tiers[tierKey];
  if (!t || !Number.isFinite(t[0]) || !Number.isFinite(t[1])) return { status: 'unknown' };
  if (t[0] === 0) return { status: 'none' };
  return t[1] > 0 ? { status: 'ok', per: t[1] } : { status: 'unknown' };
}

/** state：done 已開獎、waiting 還沒開獎、missing 官方資料裡沒有這一期。 */
export function check(game, ticket, draws, next) {
  const draw = draws.find(d => d.period === ticket.period);
  if (!draw) return { state: ticket.period >= next.period ? 'waiting' : 'missing' };
  const { k, s, tier } = judge(game, ticket, draw);
  return { state: 'done', draw, k, s, tier, prize: tier && prizeFor(draw, tier.key) };
}
