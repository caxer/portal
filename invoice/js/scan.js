// 掃描發票的畫面：開後鏡頭連續掃，或讀一張照片；只負責影像和提示，對獎由 app.js 傳進來的 check 做。
// 影像只在記憶體裡解碼，不上傳也不存。解碼程式約 1 MB，按下掃描才下載。
import { parseScan } from './rules.js?v=5b15b62c698949aa';

const $ = id => document.getElementById(id), sleep = ms => new Promise(done => setTimeout(done, ms));
const dialog = $('scan'), video = $('video'), canvas = document.createElement('canvas'), context = canvas.getContext('2d', { willReadFrequently: true });
const HINTS = {
  right: ['這是右邊的 QR code', '請對準左邊那一個'],
  broken: ['這個 QR code 內容不完整', '換一張，或關掉後輸入末三碼'],
  other: ['這不是電子發票的 QR code', '請對準發票上左邊那一個'],
  idle: ['掃不到嗎？', '靠近一點、避開反光。沒有 QR code 的發票請關掉，輸入末三碼'],
  none: ['照片裡找不到 QR code', '拍清楚左邊的 QR code 再試，或關掉後輸入末三碼'],
  photo: ['這張照片打不開', '請換一張 JPG 或 PNG'],
  decoder: ['掃描程式載入失敗', '確認有網路後再試，或關掉後輸入末三碼'],
};
// LINE、Facebook、Instagram 內建的瀏覽器常常不給用相機
const builtIn = /\bLine\/|FBAN|FBAV|Instagram/i.test(navigator.userAgent), elsewhere = '請用 Safari 或 Chrome 打開這一頁';
const TROUBLES = {
  NotAllowedError: ['沒有使用相機的權限', builtIn ? `這是 App 內建的瀏覽器，${elsewhere}` : '到瀏覽器的網站設定允許相機，再按「再試一次」'],
  NotFoundError: ['找不到相機', '可以改選照片'],
  NotReadableError: ['相機打不開', '可能正被其他 App 使用，關掉它再試一次'],
  unsupported: ['這個瀏覽器不能用相機', `${elsewhere}，或改選照片`],
  decoder: HINTS.decoder,
  stopped: ['鏡頭已經關掉', '按一下繼續掃描'],
};
TROUBLES.SecurityError = TROUBLES.NotAllowedError; TROUBLES.OverconstrainedError = TROUBLES.NotFoundError;

let check, stream, turn = 0, paused = false, tally, seen, lastResult, quiet, rightSince;

/* ---------- 解碼 ---------- */
let decoder;
function loadDecoder() {
  return decoder ??= (async () => {
    const zxing = await import('./vendor/zxing-wasm/reader/index.js?v=5b15b62c698949aa');
    try { await zxing.prepareZXingModule({ overrides: { locateFile: file => new URL('./vendor/zxing-wasm/reader/' + file, import.meta.url).href }, fireImmediately: true }); }
    catch (error) { zxing.purgeZXingModule(); throw error; }
    return zxing;
  })().catch(error => { decoder = null; throw error; });
}
/** 把來源的一塊畫進 canvas（最長邊不超過 limit），回傳裡面每個 QR code 的文字。 */
async function read(source, [x, y, width, height], limit) {
  const zxing = await loadDecoder(), scale = Math.min(1, limit / Math.max(width, height));
  canvas.width = Math.round(width * scale); canvas.height = Math.round(height * scale);
  context.drawImage(source, x, y, width, height, 0, 0, canvas.width, canvas.height);
  const found = await zxing.readBarcodes(context.getImageData(0, 0, canvas.width, canvas.height), { formats: ['QRCode'], tryHarder: true, maxNumberOfSymbols: 12 });
  return found.filter(code => code.isValid).map(code => parseScan(code.text));
}

/* ---------- 結果 ---------- */
const keyOf = ({ track, code, period }) => period.id + track + code; // 字軌隔年會重複用，要連期別一起認
const line = (tag, text) => Object.assign(document.createElement(tag), { textContent: text });
function hint(kind) { show([{ title: HINTS[kind][0], detail: HINTS[kind][1], hint: true }]); }
function show(results) {
  $('found').className = results.some(result => result.win) ? 'win' : results[0]?.hint ? 'hint' : '';
  $('found').replaceChildren(...results.map(result => {
    const item = document.createElement('div'); item.append(line('b', result.title));
    if (result.name) item.append(line('strong', result.name));
    item.append(line('span', result.detail));
    if (result.action) { const button = line('button', result.action.label); button.type = 'button'; button.className = 'ui-btn'; button.onclick = () => { close(); result.action.run(); }; item.append(button); }
    return item;
  }));
}
function present(invoices) {
  const results = invoices.map(check).sort((a, b) => Boolean(b.win) - Boolean(a.win));
  for (const { counted, win } of results) if (counted) { tally.count++; if (win) tally.wins++; }
  show(results); lastResult = quiet = performance.now(); rightSince = 0;
  $('tally').textContent = tally.count ? `這次對了 ${tally.count} 張，${tally.wins ? `中 ${tally.wins} 張` : '還沒有中的'}` : '';
  if (results.some(result => result.win)) { pause(); navigator.vibrate?.(200); $('next').focus({ preventScroll: true }); }
}
/** 停在這個結果，按「掃下一張」才繼續。 */
function pause() { paused = true; video.pause(); $('next').hidden = false; }
$('next').onclick = () => {
  paused = false; $('next').hidden = true; show([]); $('scan-close').focus({ preventScroll: true });
  const now = performance.now(); quiet = now; for (const key of seen.keys()) seen.set(key, now); // 剛才那張還在鏡頭前，不要馬上再停一次
  if (stream) { video.play().catch(() => {}); loop(turn); } else start();
};

/** 一個畫面讀到的內容。一直對著同一張不會重複跳；移開兩秒再掃才會再顯示。 */
function handle(codes) {
  const now = performance.now(), invoices = codes.filter(code => code.kind === 'invoice'), fresh = [];
  for (const invoice of invoices) {
    const key = keyOf(invoice), before = seen.get(key);
    // 上一張的結果至少留 0.8 秒，兩張一起入鏡時才看得到
    if (before === undefined || now - before > 2000) { if (now - lastResult < 800 || fresh.some(other => keyOf(other) === key)) continue; fresh.push(invoice); }
    seen.set(key, now);
  }
  if (invoices.length) quiet = now;
  if (fresh.length) return present(fresh);
  if (invoices.length || now - lastResult < 2500) return;
  if (codes.length) {
    quiet = now;
    if (codes.every(code => code.kind === 'right')) { rightSince ||= now; if (now - rightSince > 800) hint('right'); }
    else hint(codes.some(code => code.kind === 'broken') ? 'broken' : 'other');
  } else { rightSince = 0; if (now - quiet > 8000) { quiet = now; hint('idle'); } }
}

/* ---------- 鏡頭 ---------- */
function stop() { turn++; stream?.getTracks().forEach(track => { track.onended = null; track.stop(); }); stream = null; video.srcObject = null; }
function trouble(kind) {
  stop(); const [title, detail] = TROUBLES[kind] ?? TROUBLES.NotReadableError;
  $('view').className = 'off'; $('trouble').replaceChildren(line('b', title), line('span', detail));
  $('again').textContent = kind === 'stopped' ? '繼續掃描' : '再試一次'; $('again').hidden = kind === 'unsupported'; $('next').hidden = true;
}
async function start() {
  stop(); const run = turn; paused = false; $('next').hidden = true; $('view').className = 'opening'; $('trouble').replaceChildren(line('span', '正在開鏡頭…')); $('again').hidden = true;
  const ready = loadDecoder().then(() => true, () => false);
  if (!navigator.mediaDevices?.getUserMedia) return trouble('unsupported');
  let opened;
  try { opened = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } } }); }
  catch (error) { if (run === turn) trouble(error.name); return; }
  if (run !== turn) return opened.getTracks().forEach(track => track.stop()); // 等權限的時候已經關掉了
  stream = opened; const [track] = stream.getVideoTracks(); track.onended = () => trouble('NotReadableError');
  // 發票的 QR code 很小，太近又對不到焦：能放大就放大兩倍
  const { zoom } = track.getCapabilities?.() ?? {};
  if (zoom?.max > 1) track.applyConstraints({ advanced: [{ zoom: Math.min(zoom.max, 2) }] }).catch(() => {});
  video.srcObject = stream; video.play().catch(() => {});
  if (!await ready) { if (run === turn) trouble('decoder'); return; }
  if (run !== turn) return;
  $('view').className = 'live'; quiet = performance.now(); if (paused) $('next').hidden = false; else loop(run); // 等鏡頭時選了照片：先看照片的結果
}
let looping = 0;
async function loop(run) {
  const mine = ++looping, going = () => run === turn && mine === looping && !paused;
  while (going()) {
    if (video.readyState >= 2 && video.videoWidth) {
      // 只讀畫面上看得到的範圍（object-fit: cover 會裁掉邊），不會對到沒看見的發票
      const { videoWidth: w, videoHeight: h } = video, scale = Math.max(video.clientWidth / w, video.clientHeight / h), sw = Math.min(w, video.clientWidth / scale), sh = Math.min(h, video.clientHeight / scale);
      try { const codes = await read(video, [(w - sw) / 2, (h - sh) / 2, sw, sh], 1920); if (going()) handle(codes); } catch { if (going()) trouble('decoder'); return; }
    }
    await sleep(120);
  }
}
$('again').onclick = start;

/* ---------- 照片 ---------- */
$('photo').onchange = async () => {
  const [file] = $('photo').files; $('photo').value = ''; if (!file) return;
  const session = tally; pause(); $('next').hidden = true; show([{ title: '正在讀照片…', detail: '', hint: true }]);
  let codes = [], problem;
  try { await loadDecoder(); } catch { problem = 'decoder'; }
  if (!problem) try {
    const image = await createImageBitmap(file);
    try { for (const limit of [2400, 1200, 4000]) { codes = await read(image, [0, 0, image.width, image.height], limit); if (codes.some(code => code.kind === 'invoice')) break; } } finally { image.close(); }
  } catch { problem = 'photo'; }
  if (!dialog.open || session !== tally) return;
  $('next').hidden = !stream;
  const invoices = codes.filter((code, i) => code.kind === 'invoice' && codes.findIndex(other => other.kind === 'invoice' && keyOf(other) === keyOf(code)) === i);
  if (invoices.length) { for (const invoice of invoices) seen.set(keyOf(invoice), performance.now()); present(invoices); $('next').hidden = !stream; }
  else hint(problem ?? (codes.length ? ['broken', 'right', 'other'].find(kind => codes.some(code => code.kind === kind)) : 'none'));
};

/* ---------- 開關：離開、切到背景、關掉都要停鏡頭 ---------- */
function close() { stop(); dialog.close(); }
dialog.addEventListener('close', stop);
$('scan-close').onclick = close;
document.addEventListener('visibilitychange', () => { if (document.hidden && dialog.open && $('view').className !== 'off') trouble('stopped'); });
addEventListener('pagehide', () => { if (dialog.open) trouble('stopped'); });

/** check(invoice) 回傳 { title, detail, name, win, counted, action }。 */
export function openScan(checker) {
  check = checker; tally = { count: 0, wins: 0 }; seen = new Map(); lastResult = -Infinity; rightSince = 0;
  show([]); $('tally').textContent = ''; dialog.showModal(); start();
}
export const onScanClose = done => dialog.addEventListener('close', done);
