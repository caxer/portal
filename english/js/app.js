// 英文練習的外殼：三個分頁切換 extra/ 的模組，提供它們要的工具（按鈕、朗讀、存檔），並把進度存在這台裝置。
import { speech } from './speech.js?v=1ea6835533d19a6c';

const $ = id => document.getElementById(id);
const side = $('side'), content = $('content'), notice = $('notice'), slow = $('slow');
const { VerbForms, TensePark, GrammarPrep } = window;

/* ---------- 一句提醒 ---------- */
function tell(text) { notice.firstElementChild.textContent = text; notice.hidden = !text; }
notice.querySelector('button').onclick = () => tell('');

/* ---------- 存在這台裝置；同網域還有別的站，鍵都加前綴 ---------- */
const PREFIX = 'english-app.';
let warned = false;
const store = {
  get(key, fallback) { try { return JSON.parse(localStorage.getItem(PREFIX + key)) ?? fallback; } catch { return fallback; } },
  set(key, value) {
    try { localStorage.setItem(PREFIX + key, JSON.stringify(value)); }
    catch { if (!warned) { warned = true; tell('這個瀏覽器不能存進度，照樣可以練習，關掉後會重來。'); } }
  },
};

/* ---------- 舊網站的文法紀錄：同網域讀得到，第一次打開、這裡又還沒練過文法時帶進來一次。只讀，不改那一份 ---------- */
(() => {
  try {
    if (store.get('imported', false)) return;
    const old = JSON.parse(localStorage.getItem('class-share:grammar-prep') ?? 'null'), own = store.get('grammar-prep', null);
    const has = record => Boolean(record?.session) || Object.keys(record?.wrong ?? {}).length > 0 || record?.history?.length > 0;
    if (old && typeof old === 'object' && !has(own)) {
      const { questions } = window.GrammarPrepData, date = at => typeof at === 'string' && !Number.isNaN(Date.parse(at));
      const wrong = {}; for (const { id } of questions) { const { n, at } = old.wrong?.[id] ?? {}; if (Number.isInteger(n) && n > 0) wrong[id] = date(at) ? { n, at } : { n }; }
      const history = (Array.isArray(old.history) ? old.history : []).filter(entry => date(entry?.at)).map(({ at, right, total }) => ({ at, right, total }));
      const session = old.session && typeof old.session === 'object' ? { ...old.session, label: String(old.session.label ?? '文法練習').replace(/\S*英聽練習/, '英聽練習') } : null;
      const { course, view, scope, type, count } = old;
      if (has({ wrong, history, session })) store.set('grammar-prep', { course, view, scope, type, count, wrong, history, session }); // 其他欄位由 grammar-prep.js 的 load 檢查
    }
  } catch {} // 讀不到或壞掉：當作沒有
  store.set('imported', true);
})();

/* ---------- 朗讀 ---------- */
const NO_VOICE = '這台裝置沒有英文朗讀的聲音，要到系統設定加上英文語音。聽力題可以按「看答案」讀原文。';
const slowly = () => slow.getAttribute('aria-pressed') === 'true';
function paintSlow(on) { slow.setAttribute('aria-pressed', String(on)); speech.configure({ rate: on ? .65 : .9 }); }
slow.onclick = () => { paintSlow(!slowly()); store.set('slow', slowly()); };
paintSlow(store.get('slow', false) === true);

let speaking = null;
function speak(text, button, lang = 'en-US') {
  speaking?.classList.remove('speaking');
  // 有聲音清單、裡面卻沒有英文時不念：交給中文聲音念會學錯。清單是空的（有些手機一直不給）就試試看。
  if (!speech.ok || speech.allVoices.length && !speech.allVoices.some(voice => /^en([-_]|$)/i.test(voice.lang))) return tell(NO_VOICE);
  speaking = button; button?.classList.add('speaking');
  // 用 test()：整句一次念完，不照中文旁白的長度切開
  speech.test(text, { lang }).then(done => {
    if (speaking === button) { button?.classList.remove('speaking'); speaking = null; }
    if (!done && speech.issue) tell(/語言/.test(speech.issue) ? NO_VOICE : '沒有念出來。請檢查靜音、音量和藍牙，再按一次。');
  });
}

/* ---------- 給模組的工具 ---------- */
function el(tag, cls, text) { const node = document.createElement(tag); if (cls) node.className = cls; if (text != null) node.textContent = text; return node; }
function chip(label, pressed, action, count = null) {
  const node = el('button', 'chip', label); node.type = 'button'; node.setAttribute('aria-pressed', String(pressed)); node.onclick = action;
  if (count != null) node.append(el('small', null, String(count)));
  return node;
}
function shuffle(list) { const next = [...list]; for (let i = next.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [next[i], next[j]] = [next[j], next[i]]; } return next; }
const SPEAKER = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9h4l5-4v14l-5-4H4z" fill="currentColor"/><path d="M16 8.5c1.6 1.9 1.6 5.1 0 7M18.6 6c3 3.4 3 8.6 0 12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
function speakBtn(text, label, lang) {
  const node = el('button', 'spk'); node.type = 'button'; node.innerHTML = SPEAKER; node.title = label; node.setAttribute('aria-label', label);
  node.onclick = () => speak(typeof text === 'function' ? text() : text, node, lang);
  return node;
}
const ctx = { el, chip, shuffle, speak, speakBtn, store, scrollTop() { pickTense(false); window.scrollTo({ top: 0, behavior: 'instant' }); } };

/* ---------- 動詞的進度：只存動詞原形，讀回來再對到題庫 ---------- */
const verbs = {
  snapshot() {
    const { session, ...rest } = VerbForms.state;
    return { ...rest, session: session && { ...session, list: session.list.map(verb => verb.base), results: session.results.map(({ past, participle, ok }) => ({ past, participle, ok })) } };
  },
  restore({ level, pattern, search, view, session }) {
    const { state, matchesAnswer } = VerbForms, known = key => value => value === 'all' || VerbForms.verbs.some(verb => verb[key] === value);
    if (known('level')(level)) state.level = level;
    if (known('pattern')(pattern)) state.pattern = pattern;
    if (typeof search === 'string') state.search = search;
    if (['list', 'practice'].includes(view)) state.view = view;
    if (!session) return;
    const list = session.list.map(base => VerbForms.verbs.find(verb => verb.base === base)), { index } = session, answered = session.answered === true;
    const results = session.results.map(({ past, participle, ok }, i) => ({ verb: list[i], past: String(past), participle: String(participle), ok: ok === true && matchesAnswer(past, list[i].past) && matchesAnswer(participle, list[i].participle) }));
    if (list.length && list.every(Boolean) && Number.isInteger(index) && index >= 0 && index <= list.length && results.length === index + (answered ? 1 : 0)) state.session = { list, index, results, answered, drafts: { ...session.drafts } };
  },
};

/* ---------- 分頁 ---------- */
const TOPICS = {
  verbs: { module: VerbForms, progress: verbs },
  tense: { module: TensePark, progress: TensePark },
  grammar: { module: GrammarPrep }, // 自己會存
};
let topic = '';
// 舊的或壞掉的紀錄不能讓畫面打不開：讀不懂就當作沒有。
for (const [name, { progress }] of Object.entries(TOPICS)) { const saved = progress && store.get(name, null); if (saved) try { progress.restore(saved); } catch {} }

function open(name) {
  if (name === topic) return;
  save();
  TOPICS[topic]?.module.leave?.();
  speech.cancel(); topic = name; store.set('topic', name);
  for (const tab of document.querySelectorAll('#tabs [role=tab]')) {
    const selected = tab.dataset.topic === name;
    tab.setAttribute('aria-selected', String(selected));
    if (selected) { content.setAttribute('aria-label', tab.textContent); tab.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }
  }
  const { module } = TOPICS[name];
  side.hidden = !module.controls; side.className = 'side'; side.replaceChildren(); content.replaceChildren();
  if (module.controls) {
    module.controls(side, ctx);
    const pick = el('button', 'ui-btn'); pick.id = 'pick'; pick.type = 'button'; pick.setAttribute('aria-expanded', 'false'); pick.setAttribute('aria-controls', 'tense-courses');
    pick.onclick = () => pickTense(!side.classList.contains('open'));
    side.querySelector('.view-switch').after(pick);
  }
  try { module.render(content, ctx); }
  catch { content.replaceChildren(); module.render(content, ctx); } // 文法讀到壞掉的紀錄：第二次就是全新的
  paintPick();
}
/** 手機上 16 種時態收在按鈕裡；寬螢幕一直列在左邊。 */
function pickTense(show) { side.classList.toggle('open', show); $('pick')?.setAttribute('aria-expanded', String(show)); }
function paintPick() { const now = side.querySelector('[data-tense][aria-pressed=true] strong'); if (now && $('pick')) $('pick').textContent = '換時態：' + now.textContent; }

const written = {};
function save() {
  const { progress } = TOPICS[topic] ?? {}; if (!progress) return;
  const value = progress.snapshot(), text = JSON.stringify(value);
  if (written[topic] !== text) { written[topic] = text; store.set(topic, value); }
}
// 模組處理完操作之後才存
for (const type of ['click', 'input', 'change', 'submit', 'keydown']) document.addEventListener(type, () => setTimeout(() => { save(); paintPick(); }), true);

$('tabs').addEventListener('click', event => { const tab = event.target.closest('[data-topic]'); if (tab) { open(tab.dataset.topic); window.scrollTo({ top: 0, behavior: 'instant' }); } });
$('tabs').addEventListener('keydown', event => {
  const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key]; if (!step) return;
  const tabs = [...$('tabs').children], next = tabs[(tabs.indexOf(document.activeElement) + step + tabs.length) % tabs.length];
  event.preventDefault(); next.focus(); open(next.dataset.topic);
});
addEventListener('pagehide', () => { save(); speech.cancel(); }); // 剛按完就重新整理，也要存到
open(Object.hasOwn(TOPICS, store.get('topic', '')) ? store.get('topic') : 'verbs');
