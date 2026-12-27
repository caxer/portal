// 樂透對獎：下期與建議號碼、選號、存在這台裝置、對台灣彩券的開獎資料。文字一律用 textContent。
import { GAMES } from './games.js?v=00d77cdbf72e23a2';
import { anyPrize, odds } from './odds.js?v=00d77cdbf72e23a2';
import { fetchDraws, monthsFor, nextDraw, taipeiDay } from './draws.js?v=00d77cdbf72e23a2';
import { suggest } from './pick.js?v=00d77cdbf72e23a2';
import { POPULARITY } from './popularity-data.js?v=00d77cdbf72e23a2';
import { check } from './check.js?v=00d77cdbf72e23a2';
import * as store from './store.js?v=00d77cdbf72e23a2';

const RECENT = 10; // 可以選的已開獎期數
const SHOWN = 3; // 我的號碼先顯示幾組
const STALE = 5 * 60000; // 離開超過這麼久再回來，重讀開獎資料

const $ = id => document.getElementById(id);
const el = (tag, className, ...children) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  node.append(...children.filter(child => child !== null && child !== undefined));
  return node;
};
const pad2 = n => String(n).padStart(2, '0');
const dateText = date => { const [y, m, d] = date.split('-').map(Number); return `${y}/${m}/${d}（${'日一二三四五六'[new Date(y, m - 1, d).getDay()]}）`; };
const money = n => Math.round(n).toLocaleString('en-US');

// 每種彩券各記各的：開獎資料、選到一半的號碼、期別（next 是下一期）
const states = Object.fromEntries(Object.keys(GAMES).map(id => [id, { status: 'loading', draws: [], next: null, main: new Set(), extra: null, period: 'next', suggested: null, turn: 0, at: 0 }]));
let game = GAMES[store.loadGame()], tickets = store.loadTickets(), showAll = false, removed = null;
const now = () => states[game.id];
const fresh = () => Date.now() - now().at < STALE;

/* ---------- 號碼球 ---------- */

// hits：對中的號碼，null 表示不標
function balls(g, t, hits = null, label = g.extraName) {
  const item = (n, hit, extra) => el('li', extra ? 'extra' : '', el('span', hit ? 'ball hit' : 'ball', pad2(n)), hit ? el('span', 'sr', '，對中') : null, extra ? el('span', 'cap', label) : null);
  const row = el('ul', 'balls', ...t.main.map(n => item(n, hits?.main.includes(n), false)));
  if (t.extra !== null) row.append(item(t.extra, hits?.extra, true));
  return row;
}

/* ---------- 下期 ---------- */

function renderNext() {
  const { status, next } = now();
  if (status === 'loading') return $('next').replaceChildren(el('p', '', '讀取開獎資料…'));
  if (status === 'error') {
    const retry = el('button', 'ui-btn', '重試');
    retry.type = 'button'; retry.id = 'retry';
    retry.addEventListener('click', () => load(game));
    return $('next').replaceChildren(el('p', 'bad', '讀不到台灣彩券的開獎資料'), retry);
  }
  $('next').replaceChildren(el('p', 'when', `第 ${next.period} 期`), el('p', '', whenText(next)));
}

/** 還沒開獎的那一期：日期是照固定開獎日推的，改期以官方公布為準。 */
function whenText({ date }) {
  const today = taipeiDay();
  if (date > today) return `預定 ${dateText(date)}開獎`;
  return date === today ? `今天 ${dateText(date)}開獎，等官方公布` : `預定 ${dateText(date)}開獎，等官方公布`;
}

function renderSuggested() {
  $('suggested').replaceChildren(balls(game, now().suggested));
  $('chance').textContent = odds(anyPrize(game));
}

/** 換了一期就換一組；讀不到期別時先用上次那組。 */
function refreshSuggested(g, force = false) {
  const state = states[g.id], period = state.next?.period ?? null, last = state.suggested ?? store.loadSuggested(g);
  const keep = last && !force && (period === null || last.period === null || last.period === period);
  const { main, extra } = keep ? last : suggest(g, POPULARITY[g.id], last);
  state.suggested = { main, extra, period: period ?? last?.period ?? null };
  store.saveSuggested(g, state.suggested);
}

/* ---------- 選號 ---------- */

function renderGrid() {
  const make = (max, press) => Array.from({ length: max }, (_, i) => {
    const button = el('button', 'num', pad2(i + 1));
    button.type = 'button'; button.dataset.n = i + 1;
    button.addEventListener('click', () => { press(i + 1); renderPicked(); });
    return button;
  });
  $('main-grid').replaceChildren(...make(game.max, n => {
    const { main } = now();
    if (main.has(n)) main.delete(n);
    else if (main.size < 6) main.add(n);
    else return say('已經選滿 6 個，先點掉一個再選。');
    say('');
  }));
  $('extra-part').hidden = !game.extraMax;
  $('extra-grid').replaceChildren(...make(game.extraMax, n => { now().extra = now().extra === n ? null : n; say(''); }));
}

function renderPicked() {
  const { main, extra, status } = now();
  for (const button of $('main-grid').children) button.setAttribute('aria-pressed', main.has(Number(button.dataset.n)));
  for (const button of $('extra-grid').children) button.setAttribute('aria-pressed', extra === Number(button.dataset.n));
  $('main-label').textContent = `${game.extraMax ? '第一區' : '號碼'} 1–${game.max}，已選 ${main.size}／6`;
  $('extra-label').textContent = `第二區 1–${game.extraMax}，已選 ${extra ? 1 : 0}／1`;
  $('clear').disabled = !main.size && !extra;
  $('save').disabled = status !== 'ready' || main.size !== 6 || (game.extraMax > 0 && !extra);
}

function renderPeriods() {
  const state = now(), select = $('period');
  select.disabled = state.status !== 'ready';
  if (state.status !== 'ready') return select.replaceChildren(new Option(state.status === 'loading' ? '讀取中…' : '讀不到期別，請按重試', ''));
  const past = state.draws.slice(-RECENT).reverse();
  if (!past.some(d => String(d.period) === state.period)) state.period = 'next';
  select.replaceChildren(new Option(`下一期 ${state.next.period}`, 'next'), ...past.map(d => new Option(`${d.period}　${dateText(d.date)}`, d.period)));
  select.value = state.period;
}

const say = text => { $('message').textContent = text; };

function save() {
  const state = now();
  const at = state.period === 'next' ? state.next : state.draws.find(d => String(d.period) === state.period);
  const ticket = { game: game.id, period: at.period, date: at.date, main: [...state.main].sort((a, b) => a - b), extra: game.extraMax ? state.extra : null };
  if (tickets.some(t => store.sameTicket(t, ticket))) return say('這一期已經存過這組號碼。');
  if (tickets.length >= store.MAX_TICKETS) return say(`最多存 ${store.MAX_TICKETS} 組，先刪掉舊的。`);
  if (!store.saveTickets([ticket, ...tickets])) return say('這台裝置存不進去，可能是無痕模式或空間滿了。');
  tickets = [ticket, ...tickets];
  state.main.clear(); state.extra = null; removed = null;
  say('存好了。');
  renderPicked(); renderTickets();
  $('mine').scrollIntoView({ block: 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
}

/* ---------- 我的號碼 ---------- */

const PRIZE = { ok: p => `每注 ${money(p.per)} 元（稅前）`, none: () => '這一獎當期沒有人中，沒有每注獎金', unknown: () => '獎金還沒公布' };

function resultOf(ticket) {
  const { status, draws, next } = now();
  if (status === 'loading') return { text: '讀取開獎資料…' };
  if (status === 'error') return { text: '讀不到開獎資料，還沒對獎' };
  const r = check(game, ticket, draws, next);
  if (r.state === 'waiting') return { text: `還沒開獎，${whenText(ticket.period === next.period ? next : ticket)}` };
  if (r.state === 'missing') return { text: '台灣彩券的資料裡查不到這一期' };
  const hit = `中 ${r.k} 個${r.s ? `＋${game.extraName}` : ''}`;
  return { ...r, title: r.tier ? `${r.tier.name}　${hit}` : `沒中獎　${hit}`, text: r.tier ? PRIZE[r.prize.status](r.prize) : '' };
}

function ticketCard(ticket) {
  const r = resultOf(ticket), { draw } = r;
  const drop = el('button', 'ui-btn', '刪除');
  drop.type = 'button';
  drop.setAttribute('aria-label', `刪除第 ${ticket.period} 期 ${ticket.main.map(pad2).join(' ')}`);
  drop.addEventListener('click', () => remove(ticket));
  const line = (name, row) => el('div', 'pair', el('span', '', name), row);
  const drawn = draw && { main: draw.main.filter(n => ticket.main.includes(n)), extra: r.s };
  // 大樂透的特別號也可能是一般號碼裡的某一個，一起標出來
  const mine = draw && { main: ticket.main.filter(n => draw.main.includes(n) || (!game.extraMax && n === draw.extra)), extra: r.s };
  return el('li', 'card ticket',
    el('div', 'head', el('div', '', el('p', 'when', `第 ${ticket.period} 期`), draw ? el('p', 'date', `${dateText(draw.date)}開獎`) : null), drop),
    line('我的', balls(game, ticket, mine)),
    draw ? line('開獎', balls(game, draw, drawn)) : null,
    el('div', r.tier ? 'result won' : 'result', r.title ? el('p', '', el('strong', '', r.title)) : null, r.text ? el('p', '', r.text) : null));
}

function renderTickets() {
  const list = tickets.filter(t => t.game === game.id);
  $('mine').hidden = !list.length;
  $('tickets').replaceChildren(...(showAll ? list : list.slice(0, SHOWN)).map(ticketCard));
  $('more').hidden = list.length <= SHOWN;
  $('more').textContent = showAll ? '收起來' : `看全部 ${list.length} 組`;
  if (!removed) return $('undo').replaceChildren();
  const back = el('button', 'ui-btn', '復原');
  back.type = 'button';
  back.addEventListener('click', () => {
    const list = [...tickets]; list.splice(removed.index, 0, removed.ticket);
    if (store.saveTickets(list)) { tickets = list; removed = null; }
    renderTickets();
  });
  $('undo').replaceChildren(el('span', '', '刪掉了。'), back);
}

function remove(ticket) {
  const rest = tickets.filter(t => t !== ticket);
  if (!store.saveTickets(rest)) return say('這台裝置改不了存著的號碼。');
  removed = { ticket, index: tickets.indexOf(ticket) }; tickets = rest;
  renderTickets();
  $('undo').querySelector('button').focus();
}

/* ---------- 讀開獎資料、切換彩券 ---------- */

async function load(g) {
  const state = states[g.id], turn = ++state.turn;
  Object.assign(state, { status: 'loading', draws: [], next: null, at: Date.now() });
  if (g === game) render();
  try {
    const draws = await fetchDraws(g, monthsFor(taipeiDay(), tickets.filter(t => t.game === g.id).map(t => t.date)));
    if (turn !== state.turn) return;
    Object.assign(state, { status: 'ready', draws, next: nextDraw(g, draws) });
  } catch {
    if (turn !== state.turn) return;
    state.status = 'error';
  }
  refreshSuggested(g);
  if (g === game) render();
}

function render() { renderNext(); renderSuggested(); renderPicked(); renderPeriods(); renderTickets(); }

function show(id) {
  game = GAMES[id]; showAll = false; removed = null;
  for (const tab of $('tabs').children) { const on = tab.dataset.game === id; tab.setAttribute('aria-selected', on); tab.tabIndex = on ? 0 : -1; }
  $('panel').setAttribute('aria-labelledby', `tab-${id}`);
  say('');
  if (!now().suggested) refreshSuggested(game);
  renderGrid();
  if (now().status !== 'error' && fresh()) render(); else load(game);
}

for (const tab of $('tabs').children) tab.addEventListener('click', () => { store.saveGame(tab.dataset.game); show(tab.dataset.game); });
$('tabs').addEventListener('keydown', event => {
  const tabs = [...$('tabs').children], at = tabs.indexOf(document.activeElement);
  const to = { ArrowRight: (at + 1) % tabs.length, ArrowLeft: (at + tabs.length - 1) % tabs.length, Home: 0, End: tabs.length - 1 }[event.key];
  if (at < 0 || to === undefined) return;
  event.preventDefault(); tabs[to].focus(); tabs[to].click();
});
$('another').addEventListener('click', () => { refreshSuggested(game, true); renderSuggested(); });
$('use').addEventListener('click', () => {
  const { main, extra } = now().suggested;
  now().main = new Set(main); now().extra = extra;
  say(''); renderPicked();
  $('save').scrollIntoView({ block: 'center' });
});
$('clear').addEventListener('click', () => { now().main.clear(); now().extra = null; say(''); renderPicked(); });
$('period').addEventListener('change', event => { now().period = event.target.value; });
$('save').addEventListener('click', save);
$('more').addEventListener('click', () => { showAll = !showAll; renderTickets(); });
document.addEventListener('visibilitychange', () => { if (!document.hidden && !fresh()) load(game); });

show(game.id);
