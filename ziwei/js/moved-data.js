// 紫微在 2026-12-27 從 /ziwei/ 搬到 /portal/ziwei/。
// 家人與分析、「加到主畫面」提示過的紀錄，名稱都帶網址路徑，換了網址就讀不到，所以開啟時從舊名稱複製過來。
// 只複製、不刪舊的；新名稱已有資料就不蓋；讀寫失敗都照常開啟。以前記住的金鑰由 unlock.js 直接讀舊位置，不必搬。

/** 把舊路徑的 localStorage 複製到新路徑：名稱是「用途:路徑:細項」的都算，例如 ziwei:/ziwei/:data。 */
export function moveData(from, to) {
  let names = [];
  try { names = Object.keys(localStorage).filter(name => name.includes(':' + from + ':')); } catch { /* 瀏覽器不讓讀 */ }
  for (const name of names) {
    const next = name.replace(':' + from + ':', ':' + to + ':');
    try { if (localStorage.getItem(next) === null) localStorage.setItem(next, localStorage.getItem(name)); } catch { /* 這一筆放不下：其他照搬 */ }
  }
}

/** 開啟時呼叫（讀資料之前）；不在 /portal/ 底下（本機預覽）就什麼都不做。 */
export function moveHere() {
  const here = new URL('./', location.href).pathname, found = /^\/portal(\/ziwei\/)$/.exec(here);
  if (found) moveData(found[1], here);
}
