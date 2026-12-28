// 專屬連結只在入口開一次，這台裝置的入口、圖卡、小老師、紫微就都能用 AI。
// 記住的是不可匯出的 CryptoKey（IndexedDB），用它解開公開的 /portal/key.json；Claude API key 與 GitHub token 只放記憶體。
// 入口、小老師、紫微的 public/js/ 各有一份，來源是 portal；改完在 App 根目錄跑 node scripts/link-key.mjs --sync。
import './link-key.js?v=59fcee6e8916a28f';

const { LinkKey } = globalThis;
const APPS = { teacher: '小老師', ziwei: '紫微' };
// key.json 每一格寫明自己的用途（ctx）：小老師的連結有 { apiKey, github }，原本紫微的連結只有 { apiKey }。
export const CONTEXTS = ['teacher/user/v3', 'ziwei/key/v1'];

/** 入口的網址；小老師、紫微在它的下一層。本機單獨開一個 app 時就是網站根目錄。 */
const portal = () => new URL(/\/portal\/(?:teacher|ziwei)\/$/.test(new URL('./', location.href).pathname) ? '../' : './', location.href);

/* ---------- 這台裝置記住的金鑰 ---------- */

// 入口自己的，加上改版前小老師、紫微（含搬家前的舊網址）各自記住的：直接沿用，不必重貼連結。只讀不刪。
const places = () => { const { pathname } = portal(); return [...new Set([pathname, pathname + 'teacher/', pathname + 'ziwei/', '/teacher/', '/ziwei/'])]; };

/** 在一個位置的金鑰庫做 action；create 為 false 而庫不存在時回傳 undefined，也不留下空的。沒反應最多等 3 秒。 */
function inStore(place, mode, action, create = false) {
  const work = new Promise((resolve, reject) => {
    const request = indexedDB.open('link-key:' + place, 1);
    let missing = false;
    request.onupgradeneeded = () => { if (create) request.result.createObjectStore('keys'); else { missing = true; request.transaction.abort(); } };
    request.onerror = event => { event.preventDefault(); if (missing) resolve(undefined); else reject(request.error); };
    request.onsuccess = () => {
      const db = request.result;
      try {
        const tx = db.transaction('keys', mode), done = action(tx.objectStore('keys'));
        tx.oncomplete = () => { db.close(); resolve(done.result); };
        tx.onabort = tx.onerror = () => { db.close(); reject(tx.error); };
      } catch (error) { db.close(); reject(error); }
    };
  });
  let timer;
  return Promise.race([work, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('storage')), 3000); })]).finally(() => clearTimeout(timer));
}
const usable = key => key instanceof CryptoKey && key.algorithm?.name === 'AES-GCM' && !key.extractable;
async function savedKeys() {
  const found = await Promise.all(places().map(place => inStore(place, 'readonly', store => store.getAll()).catch(() => [])));
  return found.flatMap(keys => keys || []).filter(usable);
}
async function same(a, b) {
  try { return await LinkKey.open(b, await LinkKey.seal(a, 'same', 'same'), 'same') === 'same'; } catch { return false; }
}
/** 記住金鑰（已經有同一把就不再存）；瀏覽器不讓存時回傳 false。以前的留著：紫微的舊資料可能要用它解開。 */
async function remember(key, saved) {
  for (const old of saved) if (await same(old, key)) return true;
  try { await inStore(portal().pathname, 'readwrite', store => store.put(key, crypto.randomUUID()), true); } catch { return false; }
  try { await navigator.storage?.persist?.(); } catch { /* 系統可自行決定 */ }
  return true;
}

/* ---------- 解鎖 ---------- */

const offline = () => Object.assign(new Error('連不到網站，網路恢復後會自動再試。'), { code: 'offline' });
async function readSlots() {
  let res, file;
  try { res = await fetch(new URL('key.json', portal()), { cache: 'no-store' }); } catch { throw offline(); }
  // 只有 404 是還沒設定；其他狀態碼（GitHub Pages 暫時 5xx、429）當成連不到，會自動再試。
  if (res.status === 404) throw new Error('網站還沒設定好（找不到 key.json）。');
  if (!res.ok) throw offline();
  try { file = await res.json(); } catch (error) { if (error instanceof SyntaxError) throw new Error('網站還沒設定好（key.json 格式不對）。'); throw offline(); }
  if (file?.v !== 1 || !Array.isArray(file.slots)) throw new Error('網站還沒設定好（key.json 格式不對）。');
  return file.slots.filter(slot => CONTEXTS.includes(slot?.ctx));
}
async function openWith(key, slots) {
  for (const slot of slots) {
    try { const value = JSON.parse(await LinkKey.open(key, slot, slot.ctx)); if (typeof value?.apiKey === 'string') return value; } catch { /* 下一格 */ }
  }
  return null;
}

let secret = null, fresh = null, working = null, started = false, tried = false, broken = '';
/** ok：能用 AI；busy：還在開；message：要給人看的話；code：'' 沒開過連結、'offline'、'revoked'、'broken'、'setup'；fresh：這次是新開的連結。 */
export const state = { ok: false, busy: false, code: '', message: '', fresh: false };
/** 解開的 { apiKey, github? }；沒解鎖時是 null。只能放記憶體，不要寫進任何儲存。 */
export const secrets = () => secret;
/** 本機的小老師直接用這台電腦的設定，不經過連結。 */
export function useSecrets(value) { secret = value?.apiKey ? value : null; change({ ok: Boolean(secret), busy: false, code: '', message: '' }); }
/** 這台裝置有過的每一把金鑰（這次網址帶來的在前），紫微用來解開以前加密的家人資料。 */
export const knownKeys = async () => [...fresh ? [fresh] : [], ...await savedKeys()];

function change(next) { Object.assign(state, next); dispatchEvent(new Event('unlockchange')); }

async function attempt() {
  const raw = LinkKey.take(); // 立刻從網址拿掉，其他片段（例如 f=）留著
  if (raw === '') broken = '專屬連結不完整，請重新複製整段連結再開啟。';
  else if (raw) { fresh = await LinkKey.importKey(raw); broken = ''; }
  const saved = await savedKeys();
  if (!fresh && !saved.length) return { ok: false, code: broken && 'broken', message: broken };
  const slots = await readSlots(), mine = fresh && await openWith(fresh, slots);
  const others = (await Promise.all(saved.map(key => openWith(key, slots)))).filter(Boolean);
  const wrong = fresh && !mine;
  const kept = mine ? await remember(fresh, saved) : true;
  // 有寫紀錄權限的優先：兩種連結都開過的裝置，小老師才會照常記錄。
  const all = [mine, ...others].filter(Boolean);
  secret = all.find(value => value.github?.token) || all[0] || null;
  if (!secret) return { ok: false, code: 'revoked', message: wrong ? '這條專屬連結已失效，請向管理者索取新的連結。' : '這台裝置用的專屬連結已停用，請向管理者索取新的連結。' };
  return { ok: true, code: '', fresh: Boolean(mine), message: broken || (wrong ? '這條專屬連結已失效，先沿用這台裝置原本的。' : kept ? '' : '這個瀏覽器無法記住，下次仍要用專屬連結開啟。') };
}

/** 開啟時呼叫一次（在 OpenGuide.gate() 之後）；之後連不到網站或在別的分頁解鎖，回到畫面會自動再試。回傳 state。 */
export function unlock() {
  started = true;
  return working ??= (async () => {
    change({ busy: true });
    let next;
    try { next = await attempt(); }
    catch (error) { next = { ok: false, code: error.code || 'setup', message: error.message }; }
    working = null; tried = true;
    change({ fresh: false, ...next, busy: false });
    return state;
  })();
}
/** 按「貼上專屬連結」；剪貼簿讀不到或不是連結時丟錯。 */
export async function pasteLink() {
  const key = await LinkKey.fromClipboard();
  await working;
  fresh = key; broken = '';
  return unlock();
}
function retry() { if (started && !state.ok && document.visibilityState !== 'hidden') unlock(); }
if (typeof document !== 'undefined') {
  addEventListener('online', retry); addEventListener('pageshow', retry); document.addEventListener('visibilitychange', retry);
}

/* ---------- 沒解鎖時的一句說明和按鈕（樣式在 shared/app.css 的 ui-locked） ---------- */

/** 放進 host；解鎖後自動收起。app 是 'teacher'、'ziwei' 時按鈕到入口解鎖再回來；入口自己的直接貼上連結。 */
export function lockNotice(host, app, text = '解鎖後才能用 AI。') {
  const note = document.createElement('span');
  const button = document.createElement(app ? 'a' : 'button');
  button.className = 'ui-btn';
  if (app) { button.href = new URL('?unlock=' + app, portal()).href; button.textContent = '到入口解鎖'; }
  else { button.type = 'button'; button.textContent = '貼上專屬連結'; }
  button.title = '先複製專屬連結再按。解鎖一次，這台裝置的圖卡、小老師、紫微都能用。連結就是鑰匙，請勿轉傳。';
  let failed = '';
  if (!app) button.onclick = async () => {
    failed = ''; button.disabled = true;
    try { await pasteLink(); } catch (error) { failed = error.message; }
    button.disabled = false; draw();
  };
  function draw() {
    host.hidden = (state.ok && !state.message) || !tried;
    note.textContent = failed || state.message || text;
    button.hidden = state.ok || state.code === 'offline';
  }
  host.classList.add('ui-locked'); host.setAttribute('role', 'status'); host.replaceChildren(note, button);
  addEventListener('unlockchange', draw); draw();
}
/** 入口用：從哪個 app 過來解鎖（?unlock=teacher），回傳要回去的網址；不是就回傳空字串。 */
export function returnTo() { const app = new URLSearchParams(location.search).get('unlock'); return Object.hasOwn(APPS, app || '') ? new URL(app + '/', portal()).href : ''; }

/* ---------- 呼叫 Claude ---------- */

const LOCKED = '還沒解鎖，請先到入口用專屬連結解鎖。';
/** 直接送 Messages API，回傳 Response。 */
export function askClaude(request, signal) {
  if (!secret) return Promise.reject(Object.assign(new Error(LOCKED), { code: 'locked' }));
  return fetch('https://api.anthropic.com/v1/messages', { method: 'POST', signal, body: JSON.stringify(request),
    headers: { 'content-type': 'application/json', 'x-api-key': secret.apiKey, 'anthropic-version': '2026-10-21', 'anthropic-dangerous-direct-browser-access': 'true' } });
}
/** 給 Anthropic SDK 的設定；wrap 可以包住回來的 Response。沒解鎖時丟錯。 */
export function sdkOptions(wrap = response => response) {
  if (!secret) throw Object.assign(new Error(LOCKED), { code: 'locked' });
  return { apiKey: secret.apiKey, dangerouslyAllowBrowser: true, fetch: async (url, init) => wrap(await fetch(url, init)) };
}
/** key 或額度的問題要管理者處理：回傳要顯示的中文，其他錯誤回傳空字串。detail 是 Claude 回的 { type, message }。 */
export function keyMessage(detail) {
  if (detail?.type === 'authentication_error') return 'Claude API key 已經失效，請管理者更新後重新發布。';
  if (detail?.type === 'permission_error') return '這把 Claude API key 沒有使用這個模型的權限。';
  if (detail?.type === 'billing_error' || /credit balance|usage limits?/i.test(detail?.message || '')) return '這個月的 AI 額度用完了，請管理者到 Claude Console 查看。';
  return '';
}
