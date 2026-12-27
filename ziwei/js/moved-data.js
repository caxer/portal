// 小老師和紫微在 2026-12-27 從 /teacher/、/ziwei/ 搬到 /portal/teacher/、/portal/ziwei/。
// 登入金鑰、紫微的家人與分析、「加到主畫面」提示過的紀錄，名稱都帶網址路徑，換了網址就讀不到，所以開啟時從舊名稱複製過來。
// 只複製、不刪舊的；新名稱已有資料就不蓋；任何一步失敗或太久都照常開啟（最多是重新貼一次專屬連結）。
// portal、teacher、ziwei 三份相同，來源是 teacher；改完在 App 根目錄跑 node scripts/link-key.mjs --sync。

// 和 link-key.js 的 db() 同一個格式。create 為 false 時，資料庫不存在就回傳 null，也不會留下空的。
function openKeys(path, create) {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('link-key:' + path, 1);
    let missing = false;
    request.onupgradeneeded = () => {
      if (create) request.result.createObjectStore('keys');
      else { missing = true; request.transaction.abort(); }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = event => { event.preventDefault(); if (missing) resolve(null); else reject(request.error); };
  });
}

/** 在一筆交易裡做 action，完成後關掉資料庫。 */
function inStore(db, mode, action) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction('keys', mode), result = action(tx.objectStore('keys'));
    tx.oncomplete = () => resolve(result.value);
    tx.onabort = tx.onerror = () => reject(tx.error);
  }).finally(() => db.close());
}

async function copyKey(from, to) {
  // 搬過一次就不再搬：連結被撤銷後新的那份會清掉，不能又從舊的搬回來。
  const mark = 'moved-key:' + to;
  if (localStorage.getItem(mark)) return;
  const old = await openKeys(from, false);
  if (!old) return;
  const key = await inStore(old, 'readonly', store => {
    const result = {}, request = store.get('main');
    request.onsuccess = () => { result.value = request.result; };
    return result;
  });
  if (!(key instanceof CryptoKey)) return;
  // 查和寫在同一筆交易：同時有別的分頁剛用新連結登入，也不會被舊的蓋掉。
  await inStore(await openKeys(to, true), 'readwrite', store => {
    const request = store.get('main');
    request.onsuccess = () => { if (!request.result) store.put(key, 'main'); };
    return {};
  });
  localStorage.setItem(mark, '1');
}

// 名稱是「用途:路徑:細項」的都算，例如 ziwei:/ziwei/:data、open-guide:/teacher/:install。
function copyItems(from, to) {
  for (const name of Object.keys(localStorage)) {
    if (!name.includes(':' + from + ':')) continue;
    const next = name.replace(':' + from + ':', ':' + to + ':');
    if (localStorage.getItem(next) === null) localStorage.setItem(next, localStorage.getItem(name));
  }
}

/** 把舊路徑的資料複製到新路徑；不會丟錯，最多等 wait 毫秒。 */
export async function moveData(from, to, wait = 3000) {
  try { copyItems(from, to); } catch { /* 不能存或空間不足：照常開啟 */ }
  let timer;
  const late = new Promise(resolve => { timer = setTimeout(resolve, wait); });
  try { await Promise.race([copyKey(from, to), late]); } catch { /* 讀不到舊的：照常開啟 */ }
  clearTimeout(timer);
}

/** 小老師、紫微開啟時呼叫（讀金鑰之前）；不在 /portal/ 底下（本機預覽）就什麼都不做。 */
export async function moveHere() {
  const here = new URL('./', location.href).pathname, found = /^\/portal(\/(?:teacher|ziwei)\/)$/.exec(here);
  if (found) await moveData(found[1], here);
}
