// 家人資料與 Claude 的分析只存在這台裝置的 localStorage（各看各的），不上傳、不加密：金鑰和密文本來就在同一台裝置，
// 加密擋不了能打開這支手機的人，而換一條專屬連結就會讓資料打不開。
// caxer.github.io 上的網站共用同一個網域，名稱加上網站目錄，不會和其他網站的資料混在一起。
// 2026-12-27 以前的資料是用專屬連結的金鑰加密的（…:data）；第一次開啟時解開、換成現在的 …:family，舊的不刪。
import './link-key.js?v=8d7b8e52d66b9a22';

const at = part => 'ziwei:' + new URL('./', location.href).pathname + ':' + part;
export const name = () => at('family');
export const oldName = () => at('data');
const OLD_CONTEXT = 'ziwei/data/v1';
export const KEEP = 5; // 保留最近 5 份分析：同一家人可以切換比較，家人或年份改過又改回來時也不必重花一次

export const EMPTY = Object.freeze({ v: 1, members: [], analyses: Object.freeze([]) });

/**
 * 分析紀錄整理成由新到舊、最多 KEEP 份的陣列：[{ hash（盤面依據指紋）, parts（每人、每組關係與流月的指紋）, value, model, usage, version（分析版本，見 ai.js 的 UPDATES；沒有就是第 1 版）, at }]。
 * 不是陣列（2026-12-12 下午約 45 分鐘存成 { 指紋: 分析 } 的物件）就當作沒有。
 */
export function keepAnalyses(analyses) {
  const list = Array.isArray(analyses) ? analyses : [];
  return list.filter(a => a && typeof a.at === 'string' && typeof a.hash === 'string' && a.value && typeof a.value === 'object')
    .sort((a, b) => b.at.localeCompare(a.at)).slice(0, KEEP);
}

function read(text) {
  const data = JSON.parse(text);
  if (data?.v !== 1 || !Array.isArray(data.members)) throw new Error('format');
  return { ...EMPTY, ...data, analyses: keepAnalyses(data.analyses) };
}

/** 讀出這台裝置的資料；沒有時回傳 null，讀不懂時丟錯。 */
export function load() {
  let text = null;
  try { text = localStorage.getItem(name()); } catch { /* 瀏覽器不讓讀 */ }
  return text ? read(text) : null;
}

/** 存起來並讀回確認；瀏覽器不讓存時回傳 false（這次開著仍可使用）。原本的讀不懂時，先另存成 …:family-unreadable 才寫。 */
export function save(data) {
  const text = JSON.stringify({ v: 1, members: data.members, analyses: keepAnalyses(data.analyses) });
  try {
    const before = localStorage.getItem(name());
    if (before) { try { read(before); } catch { localStorage.setItem(at('family-unreadable'), before); } }
    localStorage.setItem(name(), text);
    return localStorage.getItem(name()) === text;
  } catch { return false; }
}

/** 以前加密的資料搬到哪了：'waiting' 還沒打開過（金鑰不對，有新的金鑰要再試）、'moved' 搬好了、'' 沒記。 */
export const oldState = () => { try { return localStorage.getItem(at('data-state')) || ''; } catch { return ''; } };
export function setOldState(value) { try { localStorage.setItem(at('data-state'), value); } catch { /* 不能存：之後用專屬連結開啟時仍會再試 */ } }

/**
 * 解開以前加密的資料。keys 依序試（網址上的、這台裝置有過的）。
 * 回傳 { data }；沒有舊資料是 null；有舊資料但每一把都解不開時 data 是 null。只讀：舊資料與記住的金鑰都留著。
 */
export async function openOld(keys) {
  let box = null;
  try { box = localStorage.getItem(oldName()); } catch { /* 瀏覽器不讓讀 */ }
  if (!box) return null;
  for (const key of keys) {
    try { return { data: read(await LinkKey.open(key, JSON.parse(box), OLD_CONTEXT)) }; } catch { /* 試下一把 */ }
  }
  return { data: null };
}
