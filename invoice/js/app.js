// 統一發票對獎的畫面：號碼自動帶入，用掃描或末三碼連續對發票。判斷在 rules.js，鏡頭在 scan.js。
import { PRIZES, checkLast3, claimState, isNumber, judge, mergeFeeds, periods, readFeed, scanState } from './rules.js?v=dc8bb0dec6285a1f';
import { onScanClose, openScan } from './scan.js?v=dc8bb0dec6285a1f';
import builtIn from './built-in.js?v=dc8bb0dec6285a1f';

const $ = id => document.getElementById(id);
const el = (tag, cls, text) => { const node = document.createElement(tag); if (cls) node.className = cls; if (text != null) node.textContent = text; return node; };
const OFFICIAL = 'https://invoice.etax.nat.gov.tw/';
// 每次開獎由 GitHub Actions 從官方更新，見 numbers-repo/README.md
const FEED = 'https://raw.githubusercontent.com/caxer/invoice-numbers/main/numbers.json';
const date = ({ year, month, date }) => `${year}/${month}/${date}`, months = period => `${period.months[0]}–${period.months[1]} 月`;

/* ---------- 存在這台裝置；同網域還有別的站，鍵都加前綴 ---------- */
const PREFIX = 'invoice-app.';
const memory = {};
function get(key) { try { return JSON.parse(localStorage.getItem(PREFIX + key)) ?? {}; } catch { return memory[key] ?? {}; } }
function set(key, value) {
  memory[key] = value;
  try { localStorage.setItem(PREFIX + key, JSON.stringify(value)); $('notice').hidden = true; }
  catch { $('notice').textContent = '這個瀏覽器不能存資料，照樣可以對獎，關掉後紀錄會不見。'; $('notice').hidden = false; }
}
/** 只收看得懂的；壞掉的當作沒有。只留最近兩期，再舊的已經過了領獎期限。 */
let recent, next, numbers, records, current, online;
function load() {
  ({ recent, next } = periods()); numbers = mergeFeeds([builtIn, get('feed'), online]); records = {};
  const saved = get('records'), typed = get('numbers'), choice = get('choice');
  for (const { id } of recent) {
    const { count, hits, scanned } = saved?.[id] ?? {}, now = numbers[id], seen = Array.isArray(scanned) ? [...new Set(scanned)].filter(name => /^[A-Z]{2}\d{8}$/.test(name)) : [];
    const good = (Array.isArray(hits) ? hits : []).filter(hit => hit?.maybe ? /^\d{3}$/.test(hit.code) && (!now || checkLast3(now, hit.code) !== 'none') : isNumber(hit?.code) && (!now || judge(now, hit.code)))
      .map(({ code, maybe, track }) => maybe ? { code, maybe: true } : /^[A-Z]{2}$/.test(track) ? { code, track } : { code });
    // 掃過的照官方號碼重算一次：以前自己輸入錯的號碼，可能把中獎的說成沒中
    if (now) for (const name of seen) if (judge(now, name.slice(2)) && !good.some(hit => hit.track + hit.code === name)) good.unshift({ code: name.slice(2), track: name.slice(0, 2) });
    if (count > 0 || good.length || seen.length) records[id] = { count: Math.max(Number.isSafeInteger(count) && count > 0 ? count : 0, good.length, seen.length), hits: good, scanned: seen };
  }
  dropTyped(typed);
  // 開了新的一期就回到最新那期，免得還在對舊的
  current = choice?.latest === recent[0].id && recent.some(period => period.id === choice.id) ? choice.id : recent[0].id;
}
/** 舊版要自己輸入號碼：現在一律用官方的。和官方不同就提醒，比對完刪掉。 */
function dropTyped(typed) {
  if (!Object.keys(typed).length) return;
  const wrong = recent.filter(({ id }) => { const own = typed[id], now = numbers[id]; return own && now && [own.special, own.grand, ...Array.isArray(own.first) ? own.first : []].sort().join() !== [...now.special, ...now.grand, ...now.first].sort().join(); });
  if (wrong.length) { $('changed').textContent = `之前輸入的${wrong.map(months).join('、')}號碼和官方不同，已經改用官方的。用末三碼對過的發票請再對一次。`; $('changed').hidden = false; }
  if (recent.every(({ id }) => numbers[id] || !typed[id])) { delete memory.numbers; try { localStorage.removeItem(PREFIX + 'numbers'); } catch {} }
}
/** 讀網路上最新的號碼；讀不到或格式不對就繼續用手上的。 */
async function refresh() {
  try {
    const response = await fetch(FEED, { credentials: 'omit', signal: AbortSignal.timeout?.(8000) }); if (!response.ok) return;
    const feed = await response.json(); if (!readFeed(feed)) return;
    const before = JSON.stringify(numbers); online = feed; try { localStorage.setItem(PREFIX + 'feed', JSON.stringify(feed)); } catch {}
    if (JSON.stringify(mergeFeeds([builtIn, get('feed'), online])) !== before) { load(); restart(); render(); }
  } catch {}
}
const period = () => recent.find(period => period.id === current), record = (id = current) => records[id] ??= { count: 0, hits: [], scanned: [] };

/* ---------- 一張發票的輸入：先末三碼，相同才補前五碼 ---------- */
let last3 = '', front = '', stage = 'last3', done = null; // done：這張已經有結果；undo 用來退回
function restart() { last3 = front = ''; stage = 'last3'; done = null; }
function finish(result, hit) {
  const entry = record(); entry.count++; if (hit) entry.hits.unshift(hit);
  done = { ...result, hit }; set('records', records);
}
function press(digit) {
  if (done) restart();
  if (stage === 'last3') {
    last3 += digit; if (last3.length < 3) return paint();
    if (checkLast3(numbers[current], last3) === 'none') finish({ prize: null }); else stage = 'full';
  } else {
    front += digit;
    if (front.length === 5) { const code = front + last3, prize = judge(numbers[current], code); finish({ prize, code }, prize && { code }); }
  }
  paint();
}
function back() {
  if (done) { // 打錯最後一碼：這張不算，退回重打
    const entry = record(); entry.count--; if (done.hit) entry.hits.splice(entry.hits.indexOf(done.hit), 1);
    set('records', records); done = null;
  }
  if (stage === 'full' && front) front = front.slice(0, -1); else { stage = 'last3'; last3 = last3.slice(0, -1); }
  paint();
}
function clearTyping() { restart(); paint(); }
$('skip').onclick = () => { const code = last3; restart(); finish({ skipped: code }, { code, maybe: true }); paint(); $('keys').querySelector('button').focus({ preventScroll: true }); };

for (const key of ['1', '2', '3', '4', '5', '6', '7', '8', '9', '清除', '0', '⌫']) {
  const button = el('button', /\d/.test(key) ? 'digit' : 'tool', key); button.type = 'button';
  if (key === '⌫') button.setAttribute('aria-label', '退一格');
  button.onclick = key === '清除' ? clearTyping : key === '⌫' ? back : () => press(key);
  $('keys').append(button);
}
document.addEventListener('keydown', event => {
  if ($('check').hidden || !$('manual').open || $('scan').open || event.ctrlKey || event.metaKey || event.altKey || event.isComposing || event.target.closest('input')) return;
  if (/^\d$/.test(event.key)) press(event.key); else if (event.key === 'Backspace') back(); else if (event.key === 'Escape') clearTyping(); else return;
  event.preventDefault();
});

/* ---------- 掃描：依發票日期選期別，同一張只算一次 ---------- */
const prizeNote = period => `${claimState(period) === 'over' ? '但已過領獎期限' : claimState(period) === 'soon' ? date(period.from) + ' 起可領' : '領到 ' + date(period.to) + ' 為止'}，金額還沒扣稅`;
function checkScan({ track, code, period }) {
  const { id } = period, state = scanState(period, recent), name = `${track}-${code}`, when = `${period.year} 年 ${months(period)}`;
  if (state === 'soon') return { name, title: '還沒開獎', detail: `${when}，${period.draw.month}/${period.draw.date} 開獎` };
  if (state === 'old') return { name, title: '過期了，不能領獎', detail: `${when}，領獎到 ${date(period.to)}` };
  if (!numbers[id]) return { name, title: `${months(period)}的號碼還沒更新`, detail: `這張是 ${when}，晚一點再掃，或到官方頁查` };
  const prize = judge(numbers[id], code), entry = record(id), again = entry.scanned.includes(track + code);
  if (!again) { entry.count++; entry.scanned.push(track + code); if (prize) entry.hits.unshift({ code, track }); set('records', records); }
  if (current !== id) { current = id; set('choice', { id, latest: recent[0].id }); }
  const twice = again ? '。這張對過了，不重複算' : '';
  return { name, counted: !again, win: Boolean(prize), title: prize ? `中了${prize.name}！${prize.money}` : '沒中', detail: `${when}${prize ? '，' + prizeNote(period) : ''}${twice}` };
}
$('scan-open').onclick = () => { if (periods().recent[0].id !== recent[0].id) load(); if (!numbers[recent[0].id]) refresh(); restart(); openScan(checkScan); };
onScanClose(render);

/* ---------- 畫面 ---------- */
function paint() {
  const full = stage === 'full', cells = full ? front.padEnd(5) + last3 : last3.padEnd(3);
  $('ask').textContent = done ? '輸入下一張的末三碼' : full ? '再輸入前 5 碼，看中哪一獎' : '輸入發票末三碼';
  $('slots').className = full ? 'full' : '';
  $('slots').replaceChildren(...[...cells].map((digit, i) => el('span', !done && i === (full ? front : last3).length ? 'now' : '', digit.trim())));
  $('skip').hidden = !full || Boolean(done);
  const result = $('result'); let title = '', detail = '', cls = '';
  if (done?.skipped) [title, detail] = ['先記下了', `末三碼 ${done.skipped}，記得再核對完整號碼`];
  else if (done?.prize) [cls, title, detail] = ['win', `中了${done.prize.name}！${done.prize.money}`, prizeNote(period())];
  else if (done) [title, detail] = ['沒中', done.code ? '完整號碼不同，不算中獎' : '末三碼和各獎都不同'];
  else if (full) [cls, title, detail] = ['maybe', '可能中了，請核對完整號碼', checkLast3(numbers[current], last3) === 'first' ? '末三碼和頭獎相同' : '末三碼和特別獎或特獎相同，8 碼全中才算'];
  result.className = cls; result.replaceChildren(el('b', '', title), el('span', '', detail));
  paintRecord();
}
function paintRecord() {
  const { count, hits } = record();
  $('count').textContent = count; $('record').hidden = !count; disarm();
  $('hits').replaceChildren(...hits.map(({ code, maybe, track }) => {
    const prize = !maybe && judge(numbers[current], code), item = el('li'); item.append(el('b', '', maybe ? '末三碼 ' + code : track ? `${track}-${code}` : code), el('span', '', prize ? `${prize.name} ${prize.money}` : '還沒核對')); return item;
  }));
  if (count && !hits.length) $('hits').append(el('li', 'none', '目前沒有中獎的'));
}
function render() {
  const now = period(), has = numbers[current], state = claimState(now), link = OFFICIAL + (now === recent[0] ? '' : 'lastNumber.html'), ready = recent.filter(({ id }) => numbers[id]);
  $('ready').textContent = ready.length ? `${ready.map(months).join('、')}的號碼已備好` : '';
  recent.forEach((period, i) => { const tab = $('tabs').children[i]; tab.textContent = `${period.year} 年 ${months(period)}`; tab.setAttribute('aria-selected', String(period === now)); tab.tabIndex = period === now ? 0 : -1; });
  $('panel').setAttribute('aria-label', `${now.year} 年 ${months(now)}`);
  $('claim').textContent = state === 'over' ? `已過領獎期限（${date(now.to)}）` : `領獎 ${date(now.from)}～${date(now.to)}`; $('claim').className = state;
  $('check').hidden = !has; $('waiting').hidden = Boolean(has); $('source').href = $('official').href = link;
  if (!has) { $('waiting').querySelector('b').textContent = `${months(now)}的號碼還沒更新`; $('waiting').querySelector('span').textContent = `${now.draw.month}/${now.draw.date} 已經開獎，通常當天下午就會自動帶入。急著看請到官方頁。`; return; }
  const line = (name, list) => [el('dt', '', name), ...list.map(number => { const node = el('dd'); node.append(number.slice(0, 5), el('b', '', number.slice(5))); return node; })];
  $('numbers').replaceChildren(...line('特別獎', has.special), ...line('特獎', has.grand), ...line('頭獎', has.first));
  $('saved').textContent = `${months(next)}的發票 ${next.draw.month}/${next.draw.date} 開獎，會自動更新。`;
  paint();
}
function show(id) { current = id; restart(); set('choice', { id, latest: recent[0].id }); render(); }

/* ---------- 清除紀錄：按兩次 ---------- */
let armed = 0;
function disarm() { clearTimeout(armed); armed = 0; $('clear').textContent = '清除紀錄'; }
$('clear').onclick = () => {
  if (!armed) { $('clear').textContent = '確定清除？'; armed = setTimeout(disarm, 4000); return; }
  delete records[current]; set('records', records); restart(); paint();
};

/* ---------- 分頁 ---------- */
$('tabs').addEventListener('click', event => { const i = [...$('tabs').children].indexOf(event.target.closest('[role=tab]')); if (i >= 0 && recent[i].id !== current) show(recent[i].id); });
$('tabs').addEventListener('keydown', event => { if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return; event.preventDefault(); show(recent.find(period => period.id !== current).id); $('tabs').querySelector('[aria-selected=true]').focus(); });
for (const { name, money, rule } of PRIZES) { const row = el('tr'); row.append(el('th', '', name), el('td', '', money), el('td', '', rule)); $('prizes').append(row); }

// 末三碼：打開過就記得；打開時捲到看得到整個鍵盤
$('manual').open = get('manual').open === true;
$('manual').querySelector('summary').addEventListener('click', () => setTimeout(() => { const { open } = $('manual'); set('manual', { open }); if (open) $('manual').scrollIntoView({ block: 'start', behavior: 'instant' }); }));

// 回到這一頁：重新讀號碼；放著跨過開獎日就換成新的一期
document.addEventListener('visibilitychange', () => { if (document.hidden) return; if (periods().recent[0].id !== recent[0].id) { load(); restart(); render(); } refresh(); });
addEventListener('storage', event => { if (event.key?.startsWith(PREFIX)) { load(); restart(); render(); } });
load(); render(); refresh();
