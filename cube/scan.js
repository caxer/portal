// 用鏡頭看方塊的畫面：開鏡頭，一個角對著鏡頭就自動拍下三面，翻過來再拍另外三面，交給 vision.js 拼起來，結果傳回 app.js。
// 畫面只在記憶體裡算，不上傳也不存。
const Scan = (() => {
  const $ = id => document.getElementById(id), sleep = ms => new Promise(done => setTimeout(done, ms));
  const dialog = $('scan'), view = $('view'), video = $('lens'), marks = $('marks'), pen = marks.getContext('2d');
  const small = document.createElement('canvas'), eye = small.getContext('2d', { willReadFrequently: true });
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const STEPS = ['把一個角對著鏡頭，一次看到三面', '看到了！整顆翻過來，看另外三面', '六面都看到了，正在拼起來…'];
  const HINTS = {
    far: '再靠近一點', near: '拿遠一點，整顆都要在畫面裡', turn: '轉一點，讓鏡頭同時看到三面', part: '有幾格看不清楚，手從後面拿，避開反光', still: '停一下，不要動',
    stuck: '還是看不清楚嗎？按「拍這三面」先拍',
    seen1: '有一面剛才看過了，再翻過去一點', seen2: '有兩面剛才看過了，再翻過去一點', dark: '太暗了，開燈或到亮一點的地方',
  };
  // LINE、Facebook、Instagram 內建的瀏覽器常常不給用鏡頭
  const builtIn = /\bLine\/|FBAN|FBAV|Instagram/i.test(navigator.userAgent), elsewhere = '請用 Safari 或 Chrome 打開這一頁';
  const TROUBLES = {
    opening: ['正在開鏡頭…', '畫面只在這台裝置上看，不會傳出去'],
    NotAllowedError: ['沒有使用鏡頭的權限', builtIn ? `這是 App 內建的瀏覽器，${elsewhere}` : '到瀏覽器的網站設定允許相機，再按「再試一次」'],
    NotFoundError: ['找不到鏡頭', '用手機打開這一頁，就能用鏡頭看'],
    NotReadableError: ['鏡頭打不開', '可能正被其他 App 使用，關掉它再試一次'],
    unsupported: ['這個瀏覽器不能用鏡頭', elsewhere],
    stopped: ['鏡頭已經關掉', '看過的面還在，按一下繼續'],
  };
  TROUBLES.SecurityError = TROUBLES.NotAllowedError;
  TROUBLES.OverconstrainedError = TROUBLES.NotFoundError;

  let done, stream = null, turn = 0, facing = 'user';
  let shots, last;                     // 兩次看到的 { cells, clear }、剛拍的是第幾次
  let retries, blamed, enough;         // 請人整個角重看過幾次、上次是哪一次對不上、不用再補了
  let redo, held;                      // 請人重看時 { text 怎麼說, sides 哪三面, shot 只補幾格時上次看到的 }；剛說完時鏡頭前的那個角
  let found, seen, track, hint, since; // 現在看到的方塊、其中哪幾面看過了、停住沒動的那一段、提示、上次有進展的時間
  let colors, shown;                   // 小圖上 54 格的顏色、上次換圖的時間

  // ---------- 說明和兩張小圖 ----------

  const ask = text => { if ($('ask').textContent !== text) $('ask').textContent = text; };
  const count = () => shots.filter(Boolean).length;
  const step = () => redo?.text ?? STEPS[count()];
  // 第 k 次重看。鏡頭前還是同一個角的話，留三秒看說明、換角度，不要馬上又拍到一樣的；只差被擋住的那幾格就不用等，露出來就是不一樣了
  function again(k, why = null, wait = 3000) {
    shots[k] = null;
    redo = why;
    held = found && { ...found, until: performance.now() + wait };
    ask(step());
    show();
  }
  // 小圖是同一顆方塊，從相對的兩個角看：拍過的三面有顏色，還沒拍的是灰色
  const SIDES = [{ spots: Vision.seenFrom([1, 1, 1], 0), pitch: 35 }, { spots: Vision.seenFrom([-1, -1, -1], 2), pitch: 215 }];
  const slots = SIDES.map((_, k) => {
    const slot = document.createElement('button');
    slot.type = 'button';
    slot.append(document.createElement('canvas'));
    slot.addEventListener('click', () => { if (shots[k] && count() < 2) again(k); });
    return slot;
  });
  $('shots').append(...slots);
  function paint(k, pitch = SIDES[k].pitch) {
    const canvas = slots[k].firstChild, size = canvas.clientWidth, dpr = Math.min(3, devicePixelRatio || 1), ctx = canvas.getContext('2d');
    fit(canvas, size * dpr, size * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size, size);
    Cube.draw(ctx, { cx: size / 2, cy: size / 2, size, state: Cube.SOLVED, color: spot => colors[spot] ?? '#5C6673', view: { yaw: 45, pitch } });
  }
  function show() {
    colors = [];
    shots.forEach((shot, k) => {
      const { cells = [], clear } = shot ?? redo?.shot ?? {};
      cells.forEach((cell, i) => { if (clear[i]) colors[SIDES[k].spots[i]] = '#' + cell.map(v => Math.round(v).toString(16).padStart(2, '0')).join(''); });
    });
    shown = performance.now();
    slots.forEach((slot, k) => {
      slot.setAttribute('aria-label', shots[k] ? `第 ${k + 1} 次看到的三面，按一下重看` : `第 ${k + 1} 次，還沒看`);
      slot.setAttribute('aria-disabled', !shots[k]);
      paint(k);
    });
  }
  // 還差一次的時候，那張小圖從拍過的角翻到還沒拍的角，停一下再來一次。只補幾格就不用翻，停著看是哪幾格
  function tumble(now) {
    if (!dialog.open) return;
    if (count() === 1 && !calm.matches) {
      const k = shots.indexOf(null), t = redo?.shot && seen.length < 3 ? 1 : Math.min(1, Math.max(0, (now - shown) % 3400 / 1200 - 0.5));
      paint(k, SIDES[1 - k].pitch + 180 * t * t * (3 - 2 * t));
    }
    requestAnimationFrame(tumble);
  }
  // 提示要連續出現幾次才換，不然會一直跳
  function advise(kind) {
    hint = hint.kind === kind ? { kind, times: hint.times + 1 } : { kind, times: 1 };
    if (hint.times === 4) ask(kind === 'idle' ? `對不到嗎？${redo?.sides ?? '把角'}放在框的中間，按「拍這三面」` : HINTS[kind] ?? step());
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
  const isDark = ({ data }) => { let sum = 0, n = 0; for (let i = 0; i < data.length; i += 404, n++) sum += Math.max(data[i], data[i + 1], data[i + 2]); return sum / n < 40; };
  const middle = list => { list.sort((a, b) => a - b); return list[list.length >> 1]; };
  // 沒有移動：近的那個角和三條邊的另一頭，都差不到四分之一格，看到的也是同一個角
  const far = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]), cellOf = ({ ends }) => Math.max(...ends.map(end => far(end, ends[0]))) / 3;
  const still = (a, b) => a.ends.every((end, i) => far(end, b.ends[i]) < cellOf(a) / 4) && Vision.repeats(a, b).length > 1;

  function glance() {
    const image = grab(), look = Vision.look(image, found), now = performance.now(), other = shots.find(Boolean);
    found = look?.at ? { ...look, ends: [[0, 0, 0], [3, 0, 0], [0, 3, 0], [0, 0, 3]].map(look.at) } : null;
    // 只補幾格的時候，其他格照上次看到的，那幾格都露出來就能拍
    const more = found && redo?.shot ? Vision.join(redo.shot, found) : null;
    if (more) { Object.assign(found, more); if (found.hint === 'part' || !found.hint) found.hint = more.need.includes(true) ? 'part' : ''; }
    const kind = found ? found.hint : look?.hint;
    seen = found && other ? Vision.repeats(other, found) : [];
    // 還是拍過的那三面：等你翻過來，不用一直唸
    if (seen.length === 3) { track = null; since = now; advise(''); return; }
    // 有幾格被手指擋住，先請你移開；一直停著不動，就是只能這樣拿，擋住的那幾格讓 vision.js 去推
    const rough = kind === 'part' && !more && found.clear.filter(Boolean).length > 19;
    if (!look || kind && !rough) {
      track = null;
      const long = now - since > 7000;
      advise(!look ? isDark(image) ? 'dark' : long ? 'idle' : '' : kind !== 'part' ? kind : long ? 'stuck' : more ? '' : 'part');
      return;
    }
    if (seen.length) { track = null; since = now; advise(redo ? '' : 'seen' + seen.length); return; }
    if (held && now < held.until && Vision.repeats(held, found).length > 1) { advise(''); return; }
    held = null;
    // 停住不動，連看幾次才拍；每格取這幾次的中間值，多半看得清楚才算清楚
    const stays = track && still(found, track);
    track = { ...found, list: stays ? [...track.list, found] : [found], start: stays ? track.start : now };
    if (track.list.length < 4 || now - track.start < (rough ? 1500 : 350)) { advise(kind || 'still'); return; }
    keep({
      cells: found.cells.map((_, i) => [0, 1, 2].map(c => middle(track.list.map(({ cells }) => cells[i][c])))),
      clear: found.clear.map((_, i) => track.list.filter(({ clear }) => clear[i]).length * 2 > track.list.length),
    });
  }
  function keep(shot) {
    last = shots.indexOf(null);
    shots[last] = shot;
    redo = track = held = null;
    hint = { kind: '', times: 9 };
    since = performance.now();
    ask(step());
    show();
    navigator.vibrate?.(60);
    if (!calm.matches) marks.animate([{ background: 'rgb(255 255 255 / .6)' }, { background: 'transparent' }], 300);
    if (count() === 2) finish();
  }

  // 找到就把格線和看到的顏色畫在方塊上，沒看清楚的格子圈起來，拍過的那幾面打勾；沒找到就畫框。左右相反由 CSS 處理，這裡都用沒翻過的座標
  function draw() {
    const { clientWidth: w, clientHeight: h } = marks, dpr = Math.min(3, devicePixelRatio || 1), k = w / small.width;
    const at = found?.at ?? Vision.guide(small.width, small.height), { on } = Vision, main = getComputedStyle(dialog).getPropertyValue('--ui-main');
    const trace = (...points) => { pen.beginPath(); points.forEach(p => pen.lineTo(...at(p))); };
    const sides = [0, 1, 2].map(side => [on(side, 0, 0), on(side, 3, 0), on(side, 3, 3), on(side, 0, 3), on(side, 0, 0)]);
    fit(marks, w * dpr, h * dpr);
    pen.setTransform(dpr * k, 0, 0, dpr * k, 0, 0);
    pen.clearRect(0, 0, small.width, small.height + 1);
    pen.globalAlpha = 1;
    pen.lineJoin = pen.lineCap = 'round';
    pen.fillStyle = 'rgb(0 0 0 / .55)';
    if (found) for (const side of seen) { trace(...sides[side]); pen.fill(); }
    pen.strokeStyle = found && (seen.length === 3 || !found.hint && !seen.length) ? main : '#fff';      // 綠框是可以拍，或這三面拍好了
    pen.lineWidth = (found ? 4 : 2) / k;
    for (const side of sides) { trace(...side); pen.stroke(); }
    if (!found) {
      pen.globalAlpha = 0.45;
      for (const side of [0, 1, 2]) for (const t of [1, 2]) { trace(on(side, t, 0), on(side, t, 3)); pen.stroke(); trace(on(side, 0, t), on(side, 3, t)); pen.stroke(); }
      return;
    }
    const cell = cellOf(found), way = view.hasAttribute('data-mirror') ? -1 : 1;
    pen.strokeStyle = main;
    pen.lineWidth = cell * 0.22;
    for (const side of seen) {
      const [x, y] = at(on(side, 1.5, 1.5));
      pen.beginPath();
      for (const [a, b] of [[-0.6, 0], [-0.15, 0.45], [0.65, -0.45]]) pen.lineTo(x + a * cell * way, y + b * cell);
      pen.stroke();
    }
    Vision.CELLS.forEach(({ k: side, a, b }, i) => {
      const clear = found.clear[i];
      if (!found.cells[i] || seen.includes(side) || found.need && !clear && !found.need[i]) return;      // 補看的時候，推得出來的格子不用管
      if (clear) {
        pen.beginPath();
        pen.arc(...at(on(side, a, b)), cell * 0.17, 0, Math.PI * 2);
        pen.fillStyle = `rgb(${found.cells[i].map(Math.round).join()})`;
        pen.fill();
      } else trace(...[[-1, -1], [1, -1], [1, 1], [-1, 1], [-1, -1]].map(([x, y]) => on(side, a + x * 0.38, b + y * 0.38)));
      // 看清楚的外面多一圈淡淡的黑，白色的格子上也看得到；沒看清楚的和帶解一樣圈起來
      for (const [color, wide] of clear ? [['rgb(0 0 0 / .35)', 4 / k], ['#fff', 2 / k]] : [[Cube.COLORS.halo, cell * 0.2], [Cube.COLORS.ring, cell * 0.11]]) { pen.strokeStyle = color; pen.lineWidth = wide; pen.stroke(); }
    });
  }
  async function watch(run) {
    while (run === turn) {
      if (video.readyState >= 2 && video.videoWidth && count() < 2) { glance(); draw(); }
      await sleep(50);
    }
  }

  // 六面都有了：每一格都確定就交回去，不然請人再看一次。剩下還是不確定的圈起來，和手上的比一比；有一塊被扭過的話，再看也一樣
  async function finish() {
    await sleep(400);                  // 先讓第二次的三面畫出來，看得到六面都有了
    if (!dialog.open || count() < 2) return;
    const result = Vision.solve(shots), { odd, need, bent, names, worst } = result, twice = Vision.repeats(...shots).length > 0;
    const sidesOf = k => names[k].map(face => Coach.NAME[face]).join('、') + '那三面', some = k => `\u00a0${need[k].filter(Boolean).length}\u00a0格`;      // 數字和「格」不拆成兩行
    const hidden = twice || worst >= 0 ? undefined : [last, 1 - last].find(k => need[k].some((yes, i) => yes && !shots[k].clear[i]));
    if (!odd.length || bent || enough || hidden === undefined && retries === 2) { close(); done(result); return; }
    // 被擋住的只補那幾格，補到有為止
    if (hidden !== undefined) {
      const sides = sidesOf(hidden), { cells, clear } = shots[hidden];
      again(hidden, { sides, text: `${sides}還差${some(hidden)}，手換個地方拿`, shot: { cells, clear: clear.map((ok, i) => ok && !need[hidden][i]), need: need[hidden] } }, 0);
      return;
    }
    // 整個角重看，最多兩次：同一面看了兩次、看到了卻認不準（多半是光線）、錯太多。錯太多的重看還是不行，就換另一個角
    retries++;
    if (twice) { again(last, { sides: '把另外三面', text: '有一面看了兩次，整顆翻過來再看一次' }); return; }
    if (worst < 0) { const k = need[last].includes(true) ? last : 1 - last, sides = sidesOf(k); again(k, { sides, text: `${sides}有${some(k)}看不準，換亮一點的地方` }); return; }
    blamed = worst === blamed ? 1 - blamed : worst;
    again(blamed, { sides: sidesOf(blamed), text: `${sidesOf(blamed)}沒看清楚，再給鏡頭看一次` });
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
    found = track = held = null;
    seen = [];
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
    if (view.dataset.state !== 'live' || !video.videoWidth || count() === 2) return;
    if (seen.length === 3) { ask('這三面看過了，整顆翻過來看另外三面'); return; }
    enough = !!found?.need;            // 補看的時候自己按：先用這樣，不再請人補
    if (found) { keep(found); return; }
    const image = grab(), cells = Vision.read(image, Vision.guide(image.width, image.height));
    keep({ cells, clear: cells.map(Boolean) });
  });

  // ---------- 開關：關掉、離開、切到背景都要停鏡頭 ----------

  const close = () => dialog.close(), root = document.documentElement;
  let theme;                           // 打開前的深淺色，關掉要還原
  dialog.addEventListener('close', () => { stop(); if (theme) root.dataset.theme = theme; else delete root.dataset.theme; });
  $('scan-close').addEventListener('click', close);
  const leave = () => { if (dialog.open && stream) { stop(); trouble('stopped'); } };
  document.addEventListener('visibilitychange', () => { if (document.hidden) leave(); });
  addEventListener('pagehide', leave);

  // then({ colors, odd, bent })：六面看完時呼叫；中途關掉就不會呼叫。tip 是第一句要說什麼
  function open(then, tip) {
    done = then;
    shots = [null, null];
    seen = [];
    redo = tip ? { text: tip } : null;
    last = blamed = -1;
    retries = 0;
    enough = false;
    theme = root.dataset.theme;
    root.dataset.theme = 'dark';       // 螢幕暗一點，方塊上比較不會有反光
    dialog.showModal();
    show();
    requestAnimationFrame(tumble);
    start();
  }
  return { open };
})();
