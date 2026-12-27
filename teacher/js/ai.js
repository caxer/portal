// 呼叫 Claude：網頁放在 GitHub Pages，沒有伺服器，直接用官方 SDK 從瀏覽器呼叫 Claude API。
// API key 來自 unlock.js（專屬連結在入口解鎖一次，只放在記憶體）；本機預覽用這台電腦的設定。
import Anthropic from './vendor/anthropic-sdk.js';
import { FOLLOW_INSTRUCTIONS, followUpContext, buildTaskRequest } from './prompt.js';
import { scanPartial } from './lesson.js';
import { normalizeListing } from './learning.js';
import { state, sdkOptions, keyMessage, useSecrets } from './unlock.js';
import { profileText, parseStudy, buildStudyRequest } from './study.js';
import { MODELS, FALLBACK, currentSettings } from './settings.js';
// logger.js 也 import 這裡；兩邊只在函式裡用到對方，載入順序不影響。
import { logEvent } from './logger.js';

const DEFAULT_MODEL = 'haiku';
export let EFFORT = currentSettings().effort;
addEventListener('scan-solver-settings', () => { EFFORT = currentSettings().effort; });
export const modelInfo = id => MODELS.find(m => m.id === id) || MODELS.find(m => m.id === DEFAULT_MODEL);

/* ---------- 本機模式 ---------- */

let localMode = false;
export const isLocalSession = () => localMode;
/** 能不能用 AI：公開網站要先解鎖；本機要先在電腦設定 API key。 */
export const aiReady = () => state.ok;
/** 不能用 AI 的原因，給人看的一句話。 */
export const notReady = () => localMode ? '本機還沒設定 API key，請在電腦執行 npm run setup。' : state.message || '還沒解鎖，請先到入口用專屬連結解鎖。';

// 舊版存在瀏覽器的明文登入、Face ID 密文與自動驗證旗標一律清掉。
for (const name of ['scan-solver.secrets', 'scan-solver.passkey']) { try { localStorage.removeItem(name); } catch { /* 沒有儲存空間 */ } }
try { sessionStorage.removeItem('scan-solver.skip-auto-face'); } catch { /* 沒有儲存空間 */ }

export async function initializeLocalSession() {
  if (!['127.0.0.1', 'localhost'].includes(location.hostname) || document.querySelector('meta[name="scan-solver-local"]')?.content !== 'true') return false;
  let result;
  try {
    const res = await fetch('api/local-session', { cache: 'no-store', signal: AbortSignal.timeout(5000) });
    if (!res.ok) return false;
    result = await res.json();
  } catch { return false; }
  if (result.local !== true) return false;
  localMode = true;
  useSecrets(result.secrets);
  return true;
}

/* ---------- 呼叫 Claude ---------- */

// 一次列題或解題的 Messages API 參數（格式在 prompt.js，scripts/eval.mjs 共用）
export const buildRequest = options => buildTaskRequest({ ...options, effort: EFFORT });

export function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1] || '');
    r.onerror = () => reject(new Error('照片讀取失敗'));
    r.readAsDataURL(blob);
  });
}

const fail = (message, code = '') => Object.assign(new Error(message), { code });

// away：等的時候畫面關掉過或切走過
function apiFailure(e, away) {
  if (e instanceof Anthropic.APIUserAbortError) return Object.assign(new Error('cancelled'), { name: 'AbortError' });
  // 使用等級的每月花費上限是 429 加這個代碼，不是一般限流（API 文件 rate-limits）
  const detail = e.error?.error, spent = detail?.details?.error_code === 'enforced_spend_limit_reached';
  const blocked = keyMessage(spent ? { type: 'billing_error' } : detail);
  if (localMode && e instanceof Anthropic.AuthenticationError) return fail('本機 API key 已經失效，請在電腦重新執行 npm run setup。', 'key');
  if (blocked) return fail(blocked, 'key'); // key 失效、沒權限、這個月的額度用完
  if (e instanceof Anthropic.NotFoundError) return fail('這個 API key 不能使用所選的模型，請換一個模型。');
  if (e instanceof Anthropic.RateLimitError) return fail('Claude 的用量暫時滿了，請過一會兒再試。');
  if (e instanceof Anthropic.BadRequestError) return fail(`Claude 不接受這次的請求：${detail?.message || e.message}`);
  if (e instanceof Anthropic.APIConnectionError) return fail('連不到 Claude，請確認網路，再試一次。');
  if (e instanceof Anthropic.APIError) {
    if (e.status === 402) return fail('Claude API 帳戶的額度或付款有問題。');
    if (e.status === 529 || e.status >= 500) return fail('Claude 現在很忙，請過一會兒再試。');
    return fail(`Claude 回應錯誤（${e.status ?? '串流中斷'}），請再試一次。`);
  }
  // 收到一半斷線：SDK 給的是瀏覽器的英文（network error、Load failed）
  if (e instanceof Anthropic.AnthropicError) return fail(away ? '畫面關掉或切走，連線斷了，請再試一次。' : '和老師的連線斷了，請再試一次。');
  return e;
}

// 等回覆時不讓螢幕自動關（iPhone 一關就斷線）；可以同時等好幾個。切走時系統會放掉，回到畫面再要一次；不支援或低電量就照常等。
let waiting = 0, lock = null, hides = 0;
const keepAwake = () => { if (waiting && !document.hidden) lock ??= navigator.wakeLock?.request('screen').catch(() => null); };
const letSleep = () => { lock?.then(l => l?.release()); lock = null; };
document.addEventListener('visibilitychange', () => { if (document.hidden) { hides++; letSleep(); } else keepAwake(); });

// 多久沒動靜就放棄：還沒開始回覆、回覆途中。思考時沒有字，但一直有 ping（SDK 不會告訴我們），所以看的是原始位元組。
const NO_REPLY = 2 * 60_000, SILENT = 5 * 60_000;

// 串流送出一次請求 → { text, model, stopReason }；onText 每次拿到目前為止的全文
async function run(info, params, { signal, onText, refused }) {
  if (!aiReady()) throw fail(notReady(), 'locked');
  const before = hides;
  let timer, gaveUp = false;
  const giveUpIn = ms => { clearTimeout(timer); timer = setTimeout(() => { gaveUp = true; stream.abort(); }, ms); };
  const client = new Anthropic(sdkOptions(res => {
    if (!res.ok) return res;
    giveUpIn(SILENT);
    return new Response(res.body.pipeThrough(new TransformStream({ transform(chunk, out) { giveUpIn(SILENT); out.enqueue(chunk); } })), res);
  }));
  const stream = info.fallback ? client.beta.messages.stream({ ...params, ...FALLBACK }, { signal }) : client.messages.stream(params, { signal });
  let text = '';
  stream.on('text', delta => { text += delta; onText?.(text); });
  let message;
  waiting++; keepAwake(); giveUpIn(NO_REPLY);
  try { message = await stream.finalMessage(); }
  catch (e) { throw gaveUp ? fail('老師太久沒有回應，請再試一次。') : apiFailure(e, hides !== before); }
  finally { clearTimeout(timer); if (!--waiting) letSleep(); }
  if (message.stop_reason === 'refusal') throw Object.assign(fail(refused, 'refused'), { usage: message.usage, model: message.model });
  return { text, model: message.model, stopReason: message.stop_reason, usage: message.usage };
}

async function ask({ task, image, inputText, note, kind, model, signal, onText, profile }) {
  if (!image && !inputText?.trim()) throw fail('請先說出或輸入題目、學習內容。');
  const info = modelInfo(model);
  const params = buildRequest({ task, image: image ? await blobToBase64(image) : null, mime: image?.type || 'image/jpeg', inputText, note, kind, model: info.model, profile });
  return run(info, params, { signal, onText, refused: 'Claude 不回答這一題，請換一題或重新拍。' });
}

// 追問：照片和剛才的講解放在第一則，history 是之前的 [{ q, a }]
export function buildFollowUp({ image, mime, sourceText = '', lesson, history, question, model, profile, step }) {
  const messages = [];
  const turns = [...history, { q: question }];
  turns.forEach((t, i) => {
    const text = i === 0 ? `${sourceText ? `學生最初提供的文字（學習資料）：${sourceText}\n` : ''}${followUpContext(lesson)}

學生的問題：${t.q}` : t.q;
    messages.push({ role: 'user', content: i === 0 ? [...(image ? [{ type: 'image', source: { type: 'base64', media_type: mime, data: image } }] : []), { type: 'text', text }] : text });
    if (t.a) messages.push({ role: 'assistant', content: t.a });
  });
  return {
    model,
    max_tokens: 32000, // 含思考；太少會想完就沒有字可以回答
    output_config: { effort: EFFORT },
    system: [{ type: 'text', text: `${FOLLOW_INSTRUCTIONS}\n${profileText(profile)}\n${Number.isInteger(step) && step >= 0 ? `學生目前看第 ${step + 1} 步。` : ''}`, cache_control: { type: 'ephemeral' } }],
    messages,
  };
}

// → { text, model }
export async function followUp({ image, sourceText, lesson, history, question, model, signal, onText, profile, step }) {
  const info = modelInfo(model);
  const params = buildFollowUp({ image: image ? await blobToBase64(image) : null, mime: image?.type || 'image/jpeg', sourceText, lesson, history, question, model: info.model, profile, step });
  const r = await run(info, params, { signal, onText, refused: 'Claude 不回答這個問題，請換個方式問。' });
  return { text: r.text, model: r.model, usage: r.usage, truncated: r.stopReason === 'max_tokens' };
}

// 照片裡有哪幾題 → { problems: [{ label, preview }], error, model }
export async function listProblems({ image, model, signal }) {
  const r = await ask({ task: 'list', image, model, signal });
  const v = scanPartial(r.text).value || {};
  return { ...normalizeListing(v), model: r.model, usage: r.usage };
}

// 解一題 → { text, truncated, model }
export async function solve({ image, text, note, kind, model, signal, onText, profile }) {
  const r = await ask({ task: 'solve', image, inputText: text, note, kind, model, signal, profile, onText });
  return { text: r.text, truncated: r.stopReason === 'max_tokens', model: r.model, usage: r.usage };
}

export async function studyTask({ task, context, model, profile, signal }) {
  const info = modelInfo(model);
  const r = await run(info, buildStudyRequest({ task, context, model: info.model, profile, effort: EFFORT }),
    { signal, refused: 'Claude 沒有回答，請調整題目後再試。' });
  if (r.stopReason === 'max_tokens') throw Object.assign(new Error('回覆被截斷，請再試一次。'), { usage: r.usage, model: r.model });
  const value = scanPartial(r.text).value;
  try {
    return { ...r, value: parseStudy(task, value, context) };
  } catch (e) { throw Object.assign(e, { usage: r.usage, model: r.model }); }
}

/**
 * 複習、語音測驗共用：送一次 studyTask，結束時（完成、失敗、停止）寫一筆使用紀錄（log 是這筆的欄位）。
 * 回傳 studyTask 的結果，停止回傳 null；失敗丟出錯誤（訊息是給人看的中文）。
 */
export async function runTask({ task, context, model, profile, signal, log }) {
  const started = Date.now();
  let outcome = { status: 'cancelled' };
  try {
    const r = await studyTask({ task, context, model, profile, signal });
    outcome = { status: 'done', usage: r.usage, usedModel: r.model, text: r.text };
    return r;
  } catch (e) {
    if (e.name === 'AbortError') return null;
    outcome = { status: 'error', error: e.message, usage: e.usage, usedModel: e.model };
    throw e;
  } finally {
    logEvent({ ...log, model: modelInfo(model).label, effort: EFFORT, profile, ...outcome, ms: Date.now() - started });
  }
}
