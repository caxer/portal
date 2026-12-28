// 統一發票對獎的畫面：選期別、輸入這一期的號碼、用鍵盤或掃描連續對發票。判斷在 rules.js，鏡頭在 scan.js。
import { PRIZES, checkLast3, claimState, isNumber, judge, parsePaste, periods, scanState, validNumbers } from './rules.js?v=5b15b62c698949aa';
import { onScanClose, openScan } from './scan.js?v=5b15b62c698949aa';

const $ = id => document.getElementById(id), form = $('enter');
const el = (tag, cls, text) => { const node = document.createElement(tag); if (cls) node.className = cls; if (text != null) node.textContent = text; return node; };
const OFFICIAL = 'https://invoice.etax.nat.gov.tw/';
const date = ({ year, month, date }) => `${year}/${month}/${date}`, months = period => `${period.months[0]}–${period.months[1]} 月`;

/* ---------- 存在這台裝置；同網域還有別的站，鍵都加前綴 ---------- */
const PREFIX = 'invoice-app.';
const memory = {};
function get(key) { try { return JSON.parse(localStorage.getItem(PREFIX + key)) ?? {}; } catch { return memory[key] ?? {}; } }
function set(key, value) {
  memory[key] = value;
  try { localStorage.setItem(PREFIX + key, JSON.stringify(value)); $('notice').hidden = true; }
  catch { $('notice').textContent = '這個瀏覽器不能存資料，照樣可以對獎，關掉後號碼和紀錄會不見。'; $('notice').hidden = false; }
}
/** 只收看得懂的；壞掉的當作沒有。只留最近兩期，再舊的已經過了領獎期限。 */
function load() {
  const all = periods(); ({ recent, next } = all);
  const savedNumbers = get('numbers'), savedRecords = get('records'), choice = get('choice');
  numbers = {}; records = {};
  for (const { id } of recent) {
    if (!validNumbers(savedNumbers?.[id])) continue;
    numbers[id] = savedNumbers[id];
    const { count, hits, scanned } = savedRecords?.[id] ?? {}, seen = Array.isArray(scanned) ? [...new Set(scanned)].filter(name => /^[A-Z]{2}\d{8}$/.test(name)) : [];
    const good = Array.isArray(hits) ? hits.filter(hit => hit?.maybe ? /^\d{3}$/.test(hit.code) && checkLast3(numbers[id], hit.code) !== 'none' : isNumber(hit?.code) && judge(numbers[id], hit.code)).map(({ code, maybe, track }) => maybe ? { code, maybe: true } : /^[A-Z]{2}$/.test(track) ? { code, track } : { code }) : [];
    records[id] = { count: Math.max(Number.isSafeInteger(count) && count > 0 ? count : 0, good.length, seen.length), hits: good, scanned: seen };
  }
  // 開了新的一期就回到最新那期，免得還在對舊的
  current = choice?.latest === recent[0].id && recent.some(period => period.id === choice.id) ? choice.id : recent[0].id;
}
let recent, next, numbers, records, current, editing = false;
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
  if ($('check').hidden || $('scan').open || event.ctrlKey || event.metaKey || event.altKey || event.isComposing || event.target.closest('input')) return;
  if (/^\d$/.test(event.key)) press(event.key); else if (event.key === 'Backspace') back(); else if (event.key === 'Escape') clearTyping(); else return;
  event.preventDefault();
});

/* ---------- 掃描：依發票日期選期別，同一張只算一次 ---------- */
const prizeNote = period => `${claimState(period) === 'over' ? '但已過領獎期限' : claimState(period) === 'soon' ? date(period.from) + ' 起可領' : '領到 ' + date(period.to) + ' 為止'}，金額還沒扣稅`;
function checkScan({ track, code, period }) {
  const { id } = period, state = scanState(period, recent), name = `${track}-${code}`, when = `${period.year} 年 ${months(period)}`;
  if (state === 'soon') return { name, title: '還沒開獎', detail: `${when}，${period.draw.month}/${period.draw.date} 開獎` };
  if (state === 'old') return { name, title: '過期了，不能領獎', detail: `${when}，領獎到 ${date(period.to)}` };
  if (!numbers[id]) return { name, title: `還沒輸入 ${months(period)}的中獎號碼`, detail: `這張是 ${when}，輸入後再掃一次`, action: { label: '去輸入號碼', run: () => { show(id); inputs[0].focus(); } } };
  const prize = judge(numbers[id], code), entry = record(id), again = entry.scanned.includes(track + code);
  if (!again) { entry.count++; entry.scanned.push(track + code); if (prize) entry.hits.unshift({ code, track }); set('records', records); }
  if (current !== id) { current = id; set('choice', { id, latest: recent[0].id }); }
  const twice = again ? '。這張對過了，不重複算' : '';
  return { name, counted: !again, win: Boolean(prize), title: prize ? `中了${prize.name}！${prize.money}` : '沒中', detail: `${when}${prize ? '，' + prizeNote(period) : ''}${twice}` };
}
$('scan-open').onclick = () => { if (periods().recent[0].id !== recent[0].id) load(); restart(); openScan(checkScan); };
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
  $('count').textContent = count; $('clear').hidden = !count; disarm();
  $('hits').replaceChildren(...hits.map(({ code, maybe, track }) => {
    const prize = !maybe && judge(numbers[current], code), item = el('li'); item.append(el('b', '', maybe ? '末三碼 ' + code : track ? `${track}-${code}` : code), el('span', '', prize ? `${prize.name} ${prize.money}` : '還沒核對')); return item;
  }));
  if (count && !hits.length) $('hits').append(el('li', 'none', '目前沒有中獎的'));
}
function render() {
  const now = period(), has = Boolean(numbers[current]), state = claimState(now), link = OFFICIAL + (now === recent[0] ? '' : 'lastNumber.html');
  recent.forEach((period, i) => { const tab = $('tabs').children[i]; tab.textContent = `${period.year} 年 ${months(period)}`; tab.setAttribute('aria-selected', String(period === now)); tab.tabIndex = period === now ? 0 : -1; });
  $('panel').setAttribute('aria-label', `${now.year} 年 ${months(now)}`);
  $('which').textContent = `對 ${now.year} 年 ${months(now)}的發票`;
  $('claim').textContent = state === 'over' ? `已過領獎期限（${date(now.to)}）` : `領獎 ${date(now.from)}～${date(now.to)}`; $('claim').className = state;
  form.hidden = has && !editing; $('check').hidden = !form.hidden;
  $('official').href = $('source').href = link;
  if (form.hidden) {
    const { special, grand, first, at } = numbers[current], line = (name, list) => [el('dt', '', name), ...list.map(number => { const node = el('dd'); node.append(number.slice(0, 5), el('b', '', number.slice(5))); return node; })];
    $('numbers').replaceChildren(...line('特別獎', [special]), ...line('特獎', [grand]), ...line('頭獎', first));
    $('saved').textContent = `你${at ? '在 ' + new Date(at).toLocaleDateString('zh-TW', { month: 'numeric', day: 'numeric', timeZone: 'Asia/Taipei' }) + ' ' : ''}輸入的。${months(next)}的發票 ${next.draw.month}/${next.draw.date} 開獎。`;
    paint();
  } else {
    $('cancel').hidden = !has; $('problem').textContent = ''; $('reset-note').hidden = !(has && record().count);
    const { special = '', grand = '', first = [] } = numbers[current] ?? {}; fill({ special, grand, first });
  }
}
function show(id) { current = id; editing = false; restart(); set('choice', { id, latest: recent[0].id }); render(); }

/* ---------- 輸入這一期的號碼 ---------- */
const inputs = [...form.querySelectorAll('input')], digits = text => text.normalize('NFKC').replace(/\D/g, '');
function fill({ special, grand, first }) { [special, grand, first[0], first[1], first[2]].forEach((text, i) => { inputs[i].value = text ?? ''; inputs[i].removeAttribute('aria-invalid'); }); }
for (const input of inputs) {
  input.addEventListener('input', event => { if (!event.isComposing) input.value = digits(input.value).slice(0, 8); input.removeAttribute('aria-invalid'); });
  input.addEventListener('paste', event => {
    const text = event.clipboardData?.getData('text') ?? ''; if (digits(text).length <= 8) return;
    event.preventDefault(); const { numbers: found, error } = parsePaste(text, period());
    $('problem').textContent = error ?? ''; if (found) { fill(found); form.querySelector('[type=submit]').focus(); }
  });
}
form.onsubmit = event => {
  event.preventDefault();
  const values = inputs.map(input => digits(input.value)), bad = inputs.filter((input, i) => !isNumber(values[i]) || values.indexOf(values[i]) !== i);
  inputs.forEach(input => bad.includes(input) ? input.setAttribute('aria-invalid', 'true') : input.removeAttribute('aria-invalid'));
  if (bad.length) { const i = inputs.indexOf(bad[0]), name = bad[0].parentElement.firstChild.data; $('problem').textContent = isNumber(values[i]) ? `${name}和前面的號碼一樣，請再看一次。` : `${name}要剛好 8 個數字，現在是 ${values[i].length} 個。`; return bad[0].focus(); }
  const [special, grand, ...first] = values, old = numbers[current];
  if (!old || [old.special, old.grand, ...old.first].join() !== values.join()) { delete records[current]; set('records', records); }
  numbers[current] = { special, grand, first, at: Date.now() }; set('numbers', numbers);
  document.activeElement?.blur(); // 焦點留在藏起來的輸入格，數字鍵會沒反應
  editing = false; restart(); render(); window.scrollTo({ top: 0, behavior: 'instant' });
};
$('edit').onclick = () => { editing = true; render(); inputs[0].focus(); };
$('cancel').onclick = () => { editing = false; render(); };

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

// 放著跨過開獎日，或在別的分頁改過號碼：回來時換成現在的
document.addEventListener('visibilitychange', () => { if (!document.hidden && periods().recent[0].id !== recent[0].id) { load(); editing = false; restart(); render(); } });
addEventListener('storage', event => { if (event.key?.startsWith(PREFIX) && !editing) { load(); restart(); render(); } });
load(); render();
