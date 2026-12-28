// 只存在這台裝置：整個網域共用 localStorage，鍵名一律 lottery. 開頭。讀到壞掉的內容就略過那一筆。
import { GAMES } from './games.js?v=c3fa6b5318f2374d';
import { MAX_LUCKY, PLANS } from './plans.js?v=c3fa6b5318f2374d';

const TICKETS = 'lottery.tickets', GAME = 'lottery.game', SUGGESTED = 'lottery.suggested', PLAN = 'lottery.plan', LUCKY = 'lottery.lucky';
export const MAX_TICKETS = 20;

const read = key => { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } };
const write = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch { return false; } };

/** 一注號碼合不合規則：6 個由小到大不重複，威力彩要有第二區。 */
export function validNumbers(game, t) {
  const inRange = (n, max) => Number.isInteger(n) && n >= 1 && n <= max;
  return Array.isArray(t?.main) && t.main.length === 6 && t.main.every((n, i) => inRange(n, game.max) && (i === 0 || n > t.main[i - 1]))
    && (game.extraMax ? inRange(t.extra, game.extraMax) : t.extra === null);
}
const validTicket = t => !!t && Object.hasOwn(GAMES, t.game) && Number.isInteger(t.period) && /^\d{4}-\d\d-\d\d$/.test(t.date) && validNumbers(GAMES[t.game], t);

export const sameTicket = (a, b) => a.game === b.game && a.period === b.period && a.extra === b.extra && a.main.join() === b.main.join();
export function loadTickets() { const list = read(TICKETS); return Array.isArray(list) ? list.filter(validTicket) : []; }
export const saveTickets = list => write(TICKETS, list);

const isPlan = id => typeof id === 'string' && Object.hasOwn(PLANS, id);
/** 每種彩券各記上次選的方案和幸運號碼。 */
export function loadPlan(game) { const id = read(PLAN)?.[game.id]; return isPlan(id) ? id : 'few'; }
export const savePlan = (game, id) => write(PLAN, { ...read(PLAN), [game.id]: id });
export function loadLucky(game) {
  const t = read(LUCKY)?.[game.id], inRange = (n, max) => Number.isInteger(n) && n >= 1 && n <= max;
  const main = Array.isArray(t?.main) ? [...new Set(t.main.filter(n => inRange(n, game.max)))].slice(0, MAX_LUCKY).sort((a, b) => a - b) : [];
  return { main, extra: inRange(t?.extra, game.extraMax) ? t.extra : null };
}
export const saveLucky = (game, lucky) => write(LUCKY, { ...read(LUCKY), [game.id]: lucky });

export const loadGame = () => { const id = read(GAME); return typeof id === 'string' && Object.hasOwn(GAMES, id) ? id : 'lotto649'; };
export const saveGame = id => write(GAME, id);

/** 每種彩券記住目前的建議號碼、它是給哪一期的、用哪個方案、統計到哪一期，重開還是同一組。 */
export function loadSuggested(game) { const t = read(SUGGESTED)?.[game.id]; return validNumbers(game, t) ? { ...t, plan: isPlan(t.plan) ? t.plan : 'few' } : null; }
export const saveSuggested = (game, t) => write(SUGGESTED, { ...read(SUGGESTED), [game.id]: t });
