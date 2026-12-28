// 用鏡頭看方塊的畫面：開鏡頭，一面一面自動拍，六面看完交給 vision.js 拼起來，結果傳回 app.js。
// 畫面只在記憶體裡算，不上傳也不存。
const Scan = (() => {
  const $ = id => document.getElementById(id), sleep = ms => new Promise(done => setTimeout(done, ms));
  const dialog = $('scan'), view = $('view'), video = $('lens'), marks = $('marks'), pen = marks.getContext('2d');
  const small = document.createElement('canvas'), eye = small.getContext('2d', { willReadFrequently: true });
  const STEPS = [
    '黃色中心朝上，綠色中心對著鏡頭，停一下就好',
    '看到了！黃色一樣朝上，往旁邊轉一面', '看到了！再往旁邊轉一面', '看到了！再轉一面，側面就看完了',
    '側面看完了，把黃色中心對著鏡頭', '最後一面：底下的白色中心', '六面都看到了，正在拼起來…',
  ];
  const HINTS = {
    far: '再靠近一點', near: '拿遠一點，九格都要在畫面裡', tilt: '把這一面正對鏡頭', part: '有幾格看不清楚，手指移開，避開反光', still: '停一下，不要動',
    seen: '這一面看過了，換下一面。要重看就點小圖', dark: '太暗了，開燈或到亮一點的地方',
  };
  // LINE、Facebook、Instagram 內建的瀏覽器常常不給用鏡頭
  const builtIn = /\bLine\/|FBAN|FBAV|Instagram/i.test(navigator.userAgent), elsewhere = '請用 Safari 或 Chrome 打開這一頁';
  const TROUBLES = {
    opening: ['正在開鏡頭…', '畫面只在這台裝置上看，不會傳出去'],
    NotAllowedError: ['沒有使用鏡頭的權限', builtIn ? `這是 App 內建的瀏覽器，${elsewhere}` : '到瀏覽器的網站設定允許相機，再按「再試一次」'],
    NotFoundError: ['找不到鏡頭', '關掉以後可以自己點顏色'],
    NotReadableError: ['鏡頭打不開', '可能正被其他 App 使用，關掉它再試一次'],
    unsupported: ['這個瀏覽器不能用鏡頭', `${elsewhere}，或關掉以後自己點顏色`],
    stopped: ['鏡頭已經關掉', '看過的面還在，按一下繼續'],
  };
  TROUBLES.SecurityError = TROUBLES.NotAllowedError;
  TROUBLES.OverconstrainedError = TROUBLES.NotFoundError;

  let done, stream = null, turn = 0, facing = 'user';
  let shots, last, retries;            // 六面看到的顏色、剛拍的是第幾面、重看過幾次
  let redo, held;                      // 空出來等重看的是哪一面、怎麼說；剛請人重看時還停在鏡頭前的那一面
  let found, track, hint, since;       // 現在看到的一面、停住沒動的那一面、提示、上次有進展的時間

  // ---------- 說明和六面小圖 ----------

  const ask = text => { if ($('ask').textContent !== text) $('ask').textContent = text; };
  const count = () => shots.filter(Boolean).length;
  // 有一面在等重看，就一直說是哪一面，拍到為止；沒有就照順序說下一面
  const wanted = () => redo[shots.indexOf(null)];
  const step = () => wanted()?.text ?? STEPS[count()];
  function again(k, face, text = `${face}，再給鏡頭看一次`) {
    shots[k] = null;
    redo[k] = { face, text };
    last = -1;
    ask(text);
    show();
  }
  $('shots').append(...Array.from({ length: 6 }, (_, k) => {
    const slot = document.createElement('button'), mini = document.createElement('div');
    mini.className = 'mini';
    mini.append(...Array.from({ length: 9 }, () => document.createElement('u')));
    slot.type = 'button';
    slot.append(mini);
    slot.addEventListener('click', () => { if (shots[k] && count() < 6) again(k, '空出來的那一面'); });
    return slot;
  }));
  function show() {
    [...$('shots').children].forEach((slot, k) => {
      const cells = shots[k];
      slot.setAttribute('aria-label', cells ? `第 ${k + 1} 面，按一下重看` : `第 ${k + 1} 面，還沒看`);
      slot.setAttribute('aria-disabled', !cells);
      [...slot.firstChild.children].forEach((cell, i) => (cells ? cell.style.setProperty('--p', `rgb(${cells[i].map(Math.round).join()})`) : cell.style.removeProperty('--p')));
    });
  }
  // 提示要連續出現幾次才換，不然會一直跳
  function advise(kind) {
    hint = hint.kind === kind ? { kind, times: hint.times + 1 } : { kind, times: 1 };
    if (hint.times === 4) ask(kind === 'idle' ? `對不到嗎？把${wanted()?.face ?? '一面'}放進框裡，按「拍這一面」` : HINTS[kind] ?? step());
  }

  // ---------- 看畫面 ----------

  // 大小沒變就不要重設畫布
  function fit(canvas, w, h) {
    if (canvas.width !== Math.round(w)) canvas.width = Math.round(w);
    if (canvas.height !== Math.round(h)) canvas.height = Math.round(h);
  }
  // 只看畫面上看得到的範圍（object-fit: cover 會裁掉邊），縮到短邊 320 點
  function grab() {
    const { videoWidth: w, videoHeight: h, clientWidth: across, clientHeight: down } = video, scale = Math.max(across / w, down / h);
    const sw = across / scale, sh = down / scale, k = 320 / Math.min(sw, sh);
    fit(small, sw * k, sh * k);
    eye.imageSmoothingQuality = 'high';
    eye.drawImage(video, (w - sw) / 2, (h - sh) / 2, sw, sh, 0, 0, small.width, small.height);
    return eye.getImageData(0, 0, small.width, small.height);
  }
  // 沒找到方塊時，畫面中間的框
  function guide() {
    const { width: w, height: h } = small, side = Math.min(w, h) * 0.72 / 3;
    return { o: [w / 2, h / 2], u: [side, 0], v: [0, side] };
  }
  const isDark = ({ data }) => { let sum = 0, n = 0; for (let i = 0; i < data.length; i += 404, n++) sum += Math.max(data[i], data[i + 1], data[i + 2]); return sum / n < 40; };
  const middle = list => { list.sort((a, b) => a - b); return list[list.length >> 1]; };
  // 沒有移動：位置和格距差不到四分之一格
  const still = (a, b) => ['o', 'u', 'v'].every(k => Math.hypot(a[k][0] - b[k][0], a[k][1] - b[k][1]) <= Math.hypot(...a.u) * 0.25);

  function glance() {
    const image = grab(), look = Vision.look(image), now = performance.now();
    found = look?.cells ? look : null;
    if (!look || look.hint) {
      track = null;
      advise(look?.hint ?? (isDark(image) ? 'dark' : now - since > 7000 ? 'idle' : ''));
      return;
    }
    const seen = shots.findIndex(cells => cells && Vision.same(cells, found.cells));
    if (seen >= 0) { track = null; since = now; advise(seen === last || wanted() ? '' : 'seen'); return; }
    // 剛請人重看，那一面還停在原處：留時間看說明、換角度，不要馬上又拍到一樣的
    if (held && now < held.until && still(found, held) && Vision.same(found.cells, held.cells)) { advise(''); return; }
    held = null;
    // 停住不動、九格都沒變，連看幾次才拍；每格取這幾次的中間值
    const stays = track && still(found, track);
    track = { ...found, list: stays && Vision.same(track.cells, found.cells) ? [...track.list, found.cells] : [found.cells], start: stays ? track.start : now };
    if (track.list.length < 4 || now - track.start < 350) advise('still');
    else keep(found.cells.map((_, i) => [0, 1, 2].map(c => middle(track.list.map(cells => cells[i][c])))));
  }
  function keep(cells) {
    last = shots.indexOf(null);
    shots[last] = cells;
    redo[last] = track = null;
    hint = { kind: '', times: 9 };
    since = performance.now();
    ask(step());
    show();
    navigator.vibrate?.(60);
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) marks.animate([{ background: 'rgb(255 255 255 / .6)' }, { background: 'transparent' }], 300);
    if (count() === 6) finish();
  }

  // 找到就把格線和看到的顏色畫在方塊上，沒找到就畫框。左右相反由 CSS 處理，這裡都用沒翻過的座標
  function draw() {
    const { clientWidth: w, clientHeight: h } = marks, dpr = Math.min(3, devicePixelRatio || 1), k = w / small.width;
    fit(marks, w * dpr, h * dpr);
    pen.setTransform(dpr * k, 0, 0, dpr * k, 0, 0);
    pen.clearRect(0, 0, small.width, small.height + 1);
    pen.globalAlpha = 1;
    pen.lineJoin = pen.lineCap = 'round';
    const { o, u, v } = found ?? guide(), at = (p, q) => [o[0] + u[0] * p + v[0] * q, o[1] + u[1] * p + v[1] * q];
    const line = (points, close) => { pen.beginPath(); points.forEach(p => pen.lineTo(...at(...p))); if (close) pen.closePath(); pen.stroke(); };
    pen.strokeStyle = found && !found.hint ? getComputedStyle(dialog).getPropertyValue('--ui-main') : '#fff';
    pen.lineWidth = (found ? 4 : 2) / k;
    line([[-1.5, -1.5], [1.5, -1.5], [1.5, 1.5], [-1.5, 1.5]], true);
    if (!found) {
      pen.globalAlpha = 0.45;
      for (const t of [-0.5, 0.5]) { line([[t, -1.5], [t, 1.5]]); line([[-1.5, t], [1.5, t]]); }
      return;
    }
    pen.strokeStyle = '#fff';
    pen.lineWidth = 2 / k;
    found.cells.forEach((cell, i) => {
      pen.beginPath();
      pen.arc(...at(i % 3 - 1, Math.floor(i / 3) - 1), Math.hypot(...u) * 0.17, 0, Math.PI * 2);
      pen.fillStyle = `rgb(${cell.map(Math.round).join()})`;
      pen.fill();
      pen.stroke();
    });
  }
  async function watch(run) {
    while (run === turn) {
      if (video.readyState >= 2 && video.videoWidth && count() < 6) { glance(); draw(); }
      await sleep(80);
    }
  }

  // 六面都有了：拼得起來就交回去，拼不起來就請再看一次最不合的那一面；重看兩次還是不行就先填好，圈出不確定的
  async function finish() {
    const run = turn;
    await sleep(400);                  // 先讓最後一面畫出來，看得到六面都有了
    if (run !== turn) return;
    const result = Vision.solve(shots), { worst } = result;
    if (worst < 0 || retries === 2) { close(); done(result); return; }
    retries++;
    held = found && worst === last ? { ...found, until: performance.now() + 3000 } : null;
    const face = result.twice ? '還沒看過的那一面' : `${Coach.NAME[result.names[worst]]}色中心那一面`;
    again(worst, face, result.twice ? `有一面看了兩次，換${face}` : `${face}沒看清楚，再給鏡頭看一次`);
  }

  // ---------- 鏡頭 ----------

  function stop() {
    turn++;
    stream?.getTracks().forEach(t => { t.onended = null; t.stop(); });
    stream = video.srcObject = null;
  }
  function trouble(kind) {
    const [title, detail] = TROUBLES[kind] ?? TROUBLES.NotReadableError, b = document.createElement('b');
    b.textContent = title;
    $('trouble').replaceChildren(b, detail);
    view.dataset.state = 'off';
    $('scan-again').hidden = kind === 'opening' || kind === 'unsupported';
    $('scan-again').textContent = kind === 'stopped' ? '繼續' : '再試一次';
  }
  async function start() {
    stop();
    const run = turn;
    found = track = null;
    hint = { kind: '', times: 9 };
    ask(step());
    trouble('opening');
    $('flip').textContent = facing === 'user' ? '換後鏡頭' : '換前鏡頭';
    if (!navigator.mediaDevices?.getUserMedia) { trouble('unsupported'); return; }
    let opened;
    try { opened = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: facing }, width: { ideal: 1280 }, height: { ideal: 720 } } }); }
    catch (error) { if (run === turn) trouble(error.name); return; }
    if (run !== turn) { opened.getTracks().forEach(t => t.stop()); return; }      // 等權限的時候已經關掉了
    stream = opened;
    const [camera] = stream.getVideoTracks();
    camera.onended = () => { stop(); trouble('NotReadableError'); };
    // 前鏡頭的畫面左右相反，看起來才像照鏡子；拿去算的影像不翻，讀到的就是正的
    view.toggleAttribute('data-mirror', (camera.getSettings?.().facingMode ?? facing) !== 'environment');
    video.srcObject = stream;
    video.play().catch(() => {});
    view.dataset.state = 'live';
    since = performance.now();
    watch(run);
  }

  $('scan-again').addEventListener('click', start);
  $('flip').addEventListener('click', () => { facing = facing === 'user' ? 'environment' : 'user'; start(); });
  $('snap').addEventListener('click', () => {
    if (view.dataset.state !== 'live' || !video.videoWidth || count() === 6) return;
    keep(found?.cells ?? Vision.read(grab(), guide()));
  });

  // ---------- 開關：關掉、離開、切到背景都要停鏡頭 ----------

  const close = () => dialog.close(), root = document.documentElement;
  let theme;                           // 打開前的深淺色，關掉要還原
  dialog.addEventListener('close', () => { stop(); if (theme) root.dataset.theme = theme; else delete root.dataset.theme; });
  $('scan-close').addEventListener('click', close);
  const leave = () => { if (dialog.open && stream) { stop(); trouble('stopped'); } };
  document.addEventListener('visibilitychange', () => { if (document.hidden) leave(); });
  addEventListener('pagehide', leave);

  // then({ colors, odd })：六面看完時呼叫；中途關掉就不會呼叫
  function open(then) {
    done = then;
    shots = Array(6).fill(null);
    redo = [];
    held = null;
    last = -1;
    retries = 0;
    show();
    theme = root.dataset.theme;
    root.dataset.theme = 'dark';       // 螢幕暗一點，方塊上比較不會有反光
    dialog.showModal();
    start();
  }
  return { open };
})();
