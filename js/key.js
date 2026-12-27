// 沿用小老師的專屬連結：讀這台裝置記住的小老師金鑰，解開小老師的 key.json 拿到 Claude API key。
// key 只放在記憶體，這裡不存任何明文。
import './link-key.js?v=d150de14f88b3b2c';
import { moveData } from './moved-data.js?v=d150de14f88b3b2c';

const TEACHER = new URL('./teacher/', location.href);
const CONTEXT = 'teacher/user/v3'; // 和 teacher/public/js/config.js 的 USER_CONTEXT 一致
let apiKey = '';

// 還沒開過新網址的小老師時，金鑰仍在舊名稱底下：先搬過來。
const moved = moveData('/teacher/', TEACHER.pathname);

// link-key.js 依「目前目錄」命名資料庫，入口在上一層，所以自己指定小老師的那一個。
function run(mode, action) {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('link-key:' + TEACHER.pathname, 1);
    request.onupgradeneeded = () => request.result.createObjectStore('keys');
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result, tx = db.transaction('keys', mode), done = action(tx.objectStore('keys'));
      tx.oncomplete = () => { db.close(); resolve(done.result); };
      tx.onabort = tx.onerror = () => { db.close(); reject(tx.error); };
    };
  });
}
const saved = () => run('readonly', s => s.get('main')).then(k => k instanceof CryptoKey ? k : null).catch(() => null);

async function unlock(key) {
  let res;
  try { res = await fetch(new URL('key.json', TEACHER), { cache: 'no-store' }); } catch { throw new Error('連不到網站，請確認網路後再試。'); }
  if (!res.ok) throw new Error('連不到網站，請稍後再試。');
  const file = await res.json();
  return JSON.parse(await LinkKey.openAny(key, file.user?.slots, CONTEXT)).apiKey;
}

// 網址帶著 #k= 開啟時，立刻從網址列移除。
const fromUrl = LinkKey.take();

async function use(key) {
  apiKey = await unlock(key);
  try { await run('readwrite', s => s.put(key, 'main')); } catch { /* 不讓存就只在這次有效 */ }
}

/** 回傳 API key；這台裝置還沒登入過時回傳空字串。 */
export async function getApiKey() {
  if (apiKey) return apiKey;
  await moved;
  const key = await saved();
  if (key) apiKey = await unlock(key);
  return apiKey;
}
/** 按「貼上專屬連結」。 */
export async function pasteLink() { await use(await LinkKey.fromClipboard()); }

if (fromUrl) { try { await use(await LinkKey.importKey(fromUrl)); } catch { /* 用的時候再說明 */ } }
