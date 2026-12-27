// 只存在這台裝置：整個網域共用 localStorage，鍵名一律 lottery. 開頭。讀到壞掉的內容就略過那一筆。
import { GAMES } from './games.js?v=00d77cdbf72e23a2';

const TICKETS = 'lottery.tickets', GAME = 'lottery.game', SUGGESTED = 'lottery.suggested';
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

export const loadGame = () => { const id = read(GAME); return typeof id === 'string' && Object.hasOwn(GAMES, id) ? id : 'lotto649'; };
export const saveGame = id => write(GAME, id);

/** 每種彩券記住目前的建議號碼和它是給哪一期的，重開還是同一組。 */
export function loadSuggested(game) { const t = read(SUGGESTED)?.[game.id]; return validNumbers(game, t) ? t : null; }
export const saveSuggested = (game, t) => write(SUGGESTED, { ...read(SUGGESTED), [game.id]: t });
