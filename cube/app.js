// 畫面。台上一次放一個「項目」：一串可以往前、往後轉的動作。
// 學公式的項目來自 lessons.js，解我的方塊的項目由 coach.js 現算，兩種用同一套播放器。
(() => {
  const { SPOTS, SOLVED, MASKS, VIEWS, run } = Cube;
  const $ = id => document.getElementById(id);
  const make = (tag, props = {}, ...kids) => {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(props)) key in node ? node[key] = value : node.setAttribute(key, value);
    node.append(...kids);
    return node;
  };
  // 台上的說明，一句一塊：排不下時在兩句中間換行
  const tell = text => { if ($('caption').textContent !== text) $('caption').firstElementChild.replaceChildren(...text.match(/[^。！？]+[。！？]?/g).map(line => make('span', { textContent: line }))); };
  const icon = id => { const box = make('i'); box.innerHTML = `<svg><use href="#i-${id}"/></svg>`; return box.firstChild; };
  const calm = matchMedia('(prefers-reduced-motion: reduce)');

  // 記住上次看到哪、鏡頭看到的那一顆；瀏覽器不給存就算了
  const KEY = 'cube-manual';
  const saved = (() => { try { return JSON.parse(localStorage.getItem(KEY)) ?? {}; } catch { return {}; } })();
  const save = change => { Object.assign(saved, change); try { localStorage.setItem(KEY, JSON.stringify(saved)); } catch { /* 不影響使用 */ } };

  // ---------- 學公式的項目 ----------

  const STAGES = [{ n: 0, name: '準備', goal: ['先學會怎麼拿、怎麼轉。'] }, ...DATA.stages];
  const BLANK = { state: SOLVED, chunks: [], rings: [], compare: [], cycles: [], marks: {}, from: 0, view: 'front', mask: 'all', done: '' };
  const PARTS = [3, 0, 1, 2].map((k, i) => ({ ...BLANK, ...DATA.parts[k], id: `part-${i + 1}`, stage: 0 }));
  // 轉動動作：20 個動作各是一個只有一步的項目，共用同一排按鈕
  const TURNS = DATA.hints.map(([token, hint], k) => ({
    ...BLANK, id: 'moves', stage: 0, name: '轉動動作', turn: k, chunks: [{ label: '', moves: [token], say: [''] }], look: `${DATA.words[token]}：${hint}`,
  }));
  const LESSONS = [...PARTS, TURNS[0], ...DATA.lessons.map(l => ({ ...BLANK, ...l, state: run(SOLVED, l.start.split(' ').filter(Boolean)) }))];

  // ---------- 台上 ----------

  let mode = 'learn', stage = 0, plan = [];                                 // mode：learn 學公式、solve 帶解、scan 還沒有方塊，等鏡頭看
  let item, moves = [], views = [], states = [], pos = 0;
  let spin = null;                 // 正在轉的那一下 { token, from, to, start, time, then }
  let playing = false, timer = 0;
  let camera = { ...VIEWS.front }, aim = camera, free = false, lag = 110;   // free：自己轉過角度；lag：鏡頭跟上要多久
  const speed = { learn: 1, solve: 0, ...saved.speed };                     // 照著轉的時候預設慢
  const SPEEDS = [{ name: '慢', wait: 1100, turn: 900 }, { name: '中', wait: 420, turn: 560 }, { name: '快', wait: 80, turn: 260 }];

  const canvas = $('cube'), ctx = canvas.getContext('2d');
  let box = {};

  // 大方塊和右下角的小圖（背面；第 3、4 關換成從上面看）：左右並排或斜著擺，選大方塊能比較大的那一種。
  // 正面看過去，方塊左右各占 size 的 0.43、中心往上 0.42、往下 0.49（近的那一邊比較大）；還沒有方塊時從一個角看，上下各占 0.48
  function resize() {
    const { clientWidth: w, clientHeight: h } = $('stage'), dpr = Math.min(3, devicePixelRatio || 1);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    const title = w < 560 ? 34 : 0;          // 窄的時候方塊讓開上面的名稱
    const tall = (h - 16 - title) / 0.91, alone = Math.min(w / 0.9, (h - 24 - title) / 0.96), beside = Math.min(w / 1.14, tall), slant = item?.stage > 2 ? Math.min(w, (h - 46) / 1.18) : Math.min(w / 0.92, (h - 66) / 1.1);
    const size = mode === 'scan' ? alone : Math.max(beside, slant), half = size * 0.43;
    const small = mode === 'scan' ? 0 : Math.max(Math.min(76, size * 0.6), Math.min(180, size * 0.34));
    const middle = (h + title) / 2 - (small && size * 0.035);
    box = {
      w, h, dpr, size, small, y: h - small / 2 - 22,
      ...(small && slant > beside ? { cx: w / 2, cy: 46 + size * 0.42 + Math.max(0, h - 46 - size * 1.2) / 2 }
        : { cx: small ? Math.max(half + 3, Math.min(w / 2, w - small * 0.8 - half)) : w / 2, cy: middle }),
    };
    box.x = Math.min(w - small / 2, box.cx + half + small * 0.6);
    Object.assign($('peek').style, { left: `${box.x - small / 2}px`, top: `${box.y - small / 2}px`, width: `${small}px`, height: `${small + 20}px` });
  }

  const paint = it => (it.mask === 'all' ? id => DATA.palette[SPOTS[id].face] : id => (MASKS[it.mask](SPOTS[id]) ? DATA.palette[SPOTS[id].face] : DATA.grey));
  const ease = t => (t < 0.5 ? 2 * t * t : 1 - 2 * (1 - t) ** 2);

  function draw(now = 0) {
    const { w, h, dpr, size, small, cx, cy, x, y } = box;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    if (mode === 'scan') { Cube.draw(ctx, { cx, cy, size, state: SOLVED, color: id => (SPOTS[id].kind === 1 ? DATA.palette[SPOTS[id].face] : '#6B7583'), view: camera, shadow: true }); return; }
    const at = spin ? Math.min(spin.from, spin.to) : pos;
    const t = spin ? ease(Math.min(1, Math.max(0, (now - spin.start) / spin.time))) : 0;
    const first = !spin && pos === item.from;
    const base = { state: states[at], color: paint(item), rings: item.rings, marks: first ? item.compare : [], spin: spin && { token: spin.token, t: spin.to > spin.from ? t : 1 - t } };
    Cube.draw(ctx, { ...base, cx, cy, size, view: camera, arrow: spin ? null : moves[pos], tags: item.tags ? { U: '上', F: '前', R: '右' } : null, shadow: true });
    const label = item.stage > 2 ? '從上面看' : Math.cos(camera.yaw * Math.PI / 180) > 0 ? '背面' : '正面';
    if ($('peek').textContent !== label) $('peek').textContent = label;
    if (item.stage > 2) Cube.drawTop(ctx, { ...base, cx: x, cy: y, size: small, swaps: first ? item.cycles : [] });
    else Cube.draw(ctx, { ...base, cx: x, cy: y, size: small * 1.1, view: { yaw: camera.yaw + 180, pitch: -camera.pitch } });
  }

  let ticking = 0, last = 0;
  const wake = () => { ticking ||= requestAnimationFrame(frame); };
  function frame(now) {
    ticking = 0;
    const k = calm.matches ? 1 : 1 - Math.exp(-Math.min(50, now - last) / lag);
    last = now;
    const turn = aim.yaw - camera.yaw, tilt = aim.pitch - camera.pitch, moving = Math.abs(turn) + Math.abs(tilt) > 0.2;
    camera = moving ? { yaw: camera.yaw + turn * k, pitch: camera.pitch + tilt * k } : { ...aim };
    if (!moving) lag = 110;
    if (spin && now - spin.start >= spin.time) {
      const { then } = spin;
      settle();
      refresh();
      then?.();
      // 整顆解完，轉一圈慶祝
      if (mode === 'solve' && pos === moves.length && !neighbour() && !calm.matches) { camera = { ...camera, yaw: camera.yaw - 360 }; lag = 450; }
    }
    draw(now);
    if (spin || moving) wake();
  }

  // 鏡頭轉到某個角度，走比較近的那一邊
  function look({ yaw, pitch }) {
    aim = { yaw: camera.yaw + ((yaw - camera.yaw) % 360 + 540) % 360 - 180, pitch };
    wake();
  }
  const follow = () => { if (!free) look(VIEWS[views[Math.min(pos, moves.length - 1)] ?? item.view]); };

  // ---------- 播放 ----------

  // 帶解一路播完要兩三分鐘，播的時候請手機不要自己關螢幕
  let awake = null;
  function stay(on) {
    if (on) awake ??= navigator.wakeLock?.request('screen').catch(() => null);
    else { awake?.then(lock => lock?.release()); awake = null; }
  }
  function settle() { if (spin) { pos = spin.to; spin = null; } }
  function pause() { playing = false; clearTimeout(timer); stay(false); }
  function turnTo(to, then) {
    settle();
    const token = moves[Math.min(pos, to)], pace = SPEEDS[speed[mode]];
    spin = { token, from: pos, to, start: performance.now(), time: calm.matches ? 1 : pace.turn * (token[1] === '2' ? 1.5 : 1), then };
    follow();
    refresh();
    wake();
  }
  // 帶解分成好幾段，一路播完就是一段接一段
  const following = () => (mode === 'solve' ? neighbour() : undefined);
  // 先亮箭頭，等一下再轉；換到下一組口訣、或有提示時多停一會
  function beat(wait) {
    clearTimeout(timer);
    const pace = SPEEDS[speed[mode]].wait, next = following();
    if (pos === moves.length && next) { timer = setTimeout(() => { open(next, true); play(pace * 2.2); }, pace * 1.5); return; }     // 新的一段先看完說明再轉
    if (pos === moves.length) { pause(); refresh(); return; }
    const linger = item.marks[pos] ? 2.5 : pos && groupOf(pos) !== groupOf(pos - 1) ? 1.5 : 1;
    timer = setTimeout(() => turnTo(pos + 1, () => playing && beat()), wait ?? pace * linger);
  }
  function play(wait = 180) {
    settle();
    if (pos === moves.length) { const next = following(); if (next) open(next, true); else pos = 0; }
    playing = true;
    stay(true);
    follow();
    refresh();
    beat(wait);
  }
  const groupOf = i => { let k = 0; while (i >= item.chunks[k].moves.length) i -= item.chunks[k++].moves.length; return k; };

  function forward() {
    pause();
    settle();
    if (item.turn !== undefined && pos) return showTurn(item.turn + 1);
    if (pos < moves.length) turnTo(pos + 1); else refresh();
  }
  function backward() {
    pause();
    settle();
    if (item.turn !== undefined && !pos) return showTurn(item.turn - 1);
    if (pos > 0) turnTo(pos - 1); else refresh();
  }
  // 點某一步：從那一步之前開始，轉一次給你看
  function showStep(i) { pause(); settle(); pos = i; turnTo(i + 1); }
  function showTurn(k) { open(TURNS[(k + TURNS.length) % TURNS.length], true); turnTo(1); }

  // ---------- 換項目 ----------

  function open(next, keep = false) {
    pause();
    spin = null;
    item = next;
    moves = item.chunks.flatMap(c => c.moves);
    views = item.chunks.flatMap(c => c.moves.map(() => c.view));
    states = moves.reduce((list, token) => [...list, Cube.move(list.at(-1), token)], [item.state]);
    pos = 0;
    if (!keep) free = false;
    if (mode === 'solve' || stage !== item.stage || !$('cards').childElementCount) { stage = item.stage; menu(); }
    document.body.dataset.stage = stage;
    document.body.removeAttribute('data-menu');
    save(mode === 'learn' ? { lesson: item.id } : { part: plan.indexOf(item) });
    link(mode === 'learn' ? item.id : 'mine');
    [...$('tabs').children].forEach(tab => tab.setAttribute('aria-selected', Number(tab.dataset.stage) === stage));
    [...$('cards').children].forEach(card => (card.item.id === item.id ? card.setAttribute('aria-current', 'true') : card.removeAttribute('aria-current')));
    $('name').textContent = item.name;
    $('kind').textContent = item.kind ?? '';
    $('count').textContent = mode === 'solve' ? `${plan.indexOf(item) + 1}／${plan.length}` : '';
    $('count').title = mode === 'solve' ? `第 ${plan.indexOf(item) + 1} 段，共 ${plan.length} 段` : '';
    $('video').hidden = !item.video;
    if (item.video) {
      const [min, sec] = item.video.split(':').map(Number);
      $('video').href = `${DATA.video}&t=${min * 60 + sec}s`;
      $('video').lastElementChild.textContent = item.video;
    }
    chips();
    resize();
    follow();
    refresh();
  }

  function chips() {
    const chip = (big, small, onclick) => make('button', { className: 'chip', onclick }, ...(big ? [make('b', { textContent: big, className: big.length > 1 ? 'two' : '' })] : []), small);
    const short = token => token.replace("2'", '2');      // 轉兩下往哪邊都一樣，箭頭會畫方向
    let i = 0;
    $('chips').classList.toggle('flat', item.turn !== undefined);
    $('chips').replaceChildren(...(item.turn !== undefined
      ? TURNS.map((t, k) => { const c = chip(short(t.chunks[0].moves[0]), '', () => showTurn(k)); c.title = t.look; return c; })
      : item.chunks.map(({ label, moves: list, say }) => make('div', { className: 'group' }, label,
        make('div', {}, ...list.map((token, k) => { const at = i++; return chip(say[k], make('small', { textContent: short(token) }), () => showStep(at)); }))))));
    fit();
  }
  // 口訣的大小：先求排數少，再求字大，高度不能擠掉方塊；都排不下就用最小的
  function fit() {
    const row = $('chips'), short = innerHeight <= 540 && innerWidth < innerHeight, limit = Math.max(156, innerHeight * (innerHeight <= 520 ? 0.42 : 0.25));
    const lines = () => new Set([...row.children].map(c => c.offsetTop + c.offsetHeight)).size;
    const fits = (size, most) => {
      row.style.setProperty('--chip', `${size}px`);
      return lines() <= most && row.scrollWidth <= row.clientWidth && row.scrollHeight <= limit;
    };
    for (const most of [1, 2, 3, 4]) {
      let low = most === 1 ? 42 : 33, high = short ? 42 : 60;          // 很矮的直放畫面，把高度留給方塊
      if (!fits(low, most)) continue;
      while (low < high) { const mid = Math.ceil((low + high) / 2); if (fits(mid, most)) low = mid; else high = mid - 1; }
      fits(low, most);
      return;
    }
  }

  // 網址記著目前這一條，複製連結就能直接打開
  function link(id) { try { history.replaceState(null, '', `#${id}`); } catch { /* 不影響使用 */ } }

  function neighbour() { const list = mode === 'learn' ? LESSONS : plan; return list[list.findIndex(it => it.id === item.id) + 1]; }

  // 跟著目前走到哪裡，更新說明、口訣和按鈕
  function refresh() {
    if (mode === 'scan') return;
    const n = moves.length, doing = spin ? Math.min(spin.from, spin.to) : pos, end = !spin && pos === n, turning = item.turn !== undefined;
    tell(turning || (!spin && !pos) ? item.look
      : !end ? `第 ${doing + 1} 步：${DATA.words[moves[doing].replace("2'", '2')]}`
        : following() && !playing ? `${item.done.replace('！', '')}！和你的方塊一樣嗎？` : item.done);
    [...$('chips').querySelectorAll('.chip')].forEach((chip, i) => {
      const now = turning ? i === item.turn : i === doing;
      chip.classList.toggle('past', !turning && i < doing);
      now ? chip.setAttribute('aria-current', 'step') : chip.removeAttribute('aria-current');
    });
    $('mark').hidden = !!spin || !item.marks[pos];
    $('mark').lastElementChild.textContent = item.marks[pos] ?? '';
    // 帶解：停著的時候選「一路播完」或「下一步」，播的時候留「暫停」；第一段「拿好」沒有步驟，直接選要怎麼看
    $('bar').toggleAttribute('data-end', end && !turning && !playing);
    $('bar').toggleAttribute('data-playing', playing);
    $('bar').toggleAttribute('data-hold', !n);
    $('play').firstElementChild.firstElementChild.setAttribute('href', playing ? '#i-pause' : '#i-play');
    $('play').title = $('play').lastElementChild.textContent = playing ? '暫停' : mode === 'solve' ? '一路播完' : '播放';
    $('play').setAttribute('aria-label', $('play').title);
    $('speed').textContent = SPEEDS[speed[mode]].name;
    $('speed').setAttribute('aria-label', `播放速度：${SPEEDS[speed[mode]].name}`);
    for (const id of ['again', 'prev']) $(id).setAttribute('aria-disabled', !turning && doing === 0 && !spin);
    if (end) {
      const next = neighbour();
      $('differ').hidden = mode === 'learn' || !next;
      $('onward').textContent = mode === 'learn' ? (next ? `下一個：${next.name}` : '換解我的方塊') : !n ? '一步一步' : next ? '一樣，下一段' : '再解一顆';
    }
    $('reset').hidden = !free;
    canvas.setAttribute('aria-label', `${item.name}，${n ? `${n} 步裡的第 ${Math.min(doing + 1, n)} 步` : '說明'}`);
    wake();
  }

  // ---------- 標籤和這一關的清單 ----------

  function tabs() {
    const choose = n => {
      const list = (mode === 'learn' ? LESSONS : plan).filter(it => it.stage === n);
      if (!list.length) return;
      const shown = n === stage && document.body.hasAttribute('data-menu');
      if (n !== stage) open(list[0]);
      document.body.toggleAttribute('data-menu', !shown);     // 手機先看圖挑一種；寬螢幕的清單本來就在旁邊
    };
    $('tabs').replaceChildren(...STAGES.slice(mode === 'learn' ? 0 : 1).map(({ n, name }) => {
      const tab = make('button', { role: 'tab', onclick: () => choose(n) }, make('i', {}, n ? String(n) : icon('cube')), name);
      tab.dataset.stage = n;
      if (mode !== 'learn' && !plan.some(it => it.stage === n)) tab.setAttribute('aria-disabled', 'true');
      return tab;
    }));
  }

  function menu() {
    const list = (mode === 'learn' ? LESSONS : plan).filter(it => it.stage === stage);
    if (mode === 'learn') $('goal').replaceChildren(...STAGES[stage].goal.map(text => make('p', { textContent: text.replace(/ (?=perm)/g, '\u00a0') })));   // 「T perm」不拆成兩行
    else {
      const total = plan.reduce((sum, it) => sum + it.chunks.reduce((n, c) => n + c.moves.length, 0), 0);
      $('goal').replaceChildren(make('p', { textContent: `這一顆分成 ${plan.length} 段，一共 ${total} 步。` }));
    }
    $('cards').replaceChildren(...list.map(it => {
      const picture = make('canvas', { width: 168, height: 168 }), g = picture.getContext('2d');
      const ready = run(it.state, it.chunks.flatMap(c => c.moves).slice(0, Math.max(0, it.from)));
      const base = { cx: 84, state: ready, color: paint(it) };
      if (it.stage > 2) Cube.drawTop(g, { ...base, cy: 84, size: 160, swaps: it.cycles });
      else Cube.draw(g, { ...base, cy: 78, size: 178, view: VIEWS[it.chunks[0]?.view ?? it.view], rings: it.rings, arrow: it.turn === undefined ? null : 'R' });
      const card = make('button', { className: 'card', title: it.look, onclick: () => open(it) }, picture, make('span', { textContent: it.name }, ...(it.kind ? [make('br'), make('small', { textContent: it.kind })] : [])));
      if (mode === 'solve' && plan.indexOf(it) < plan.indexOf(item)) card.append(icon('check'));
      card.item = it;
      return card;
    }));
  }

  // ---------- 解我的方塊 ----------

  // 方塊一律用鏡頭看，看完直接帶解：{ colors 54 格的顏色, odd 不確定的格子, bent 有一塊被扭過 }
  function begin({ colors, odd = [], bent = false }) {
    const done = Coach.solved(Coach.read(colors));
    if (done) say('這一顆已經完成了！');
    save({ colors: done ? null : colors, odd, bent, part: 0 });
    setMode('solve');
    if (!done && !calm.matches) { camera = { ...camera, yaw: camera.yaw - 360 }; lag = 450; wake(); }       // 轉一圈，六面都比一比
  }
  // 分成幾段；第一段先拿好，和手上的比一比。還沒看過就沒有
  function divide() {
    const { colors, odd = [], bent } = saved, state = colors && Coach.read(colors);
    let parts = [];
    if (state) try { parts = Coach.solve(state); } catch { say('這一顆解不開，再用鏡頭看一次。'); }
    if (!parts.length) return [];
    const same = '和你的方塊一樣嗎？', look = !odd.length ? same : !bent ? `圈起來的 ${odd.length} 格看不清楚。${same}`
      : odd.length > 2 ? '圈起來的角塊被扭過。先扭成和畫面一樣。' : '圈起來的邊塊裝反了。先拆下來裝成和畫面一樣。';
    return [{ stage: 1, name: '拿好', look: '拿好：黃色朝上、綠色對著你。' + look, state, from: 0, compare: odd }, ...parts].map((part, k) => ({ ...BLANK, from: -1, ...part, id: `part-${k + 1}` }));
  }
  const watch = tip => Scan.open(begin, tip);

  // ---------- 換模式 ----------

  const linked = () => LESSONS.find(it => `#${it.id}` === location.hash);

  function setMode(next) {
    pause();
    plan = next === 'learn' ? [] : divide();
    mode = next === 'learn' ? 'learn' : plan.length ? 'solve' : 'scan';
    document.body.dataset.mode = mode;
    document.body.removeAttribute('data-menu');
    [...$('modes').children].forEach(tab => tab.setAttribute('aria-selected', tab.dataset.mode === next));
    save({ mode: next });
    canvas.title = mode === 'scan' ? '' : '拖著轉方向，點一下走一步';
    tabs();
    $('cards').replaceChildren();
    for (const id of ['peek', 'video', 'mark', 'reset']) $(id).hidden = mode === 'scan';
    $('rescan').hidden = mode !== 'solve';
    if (mode === 'learn') open(linked() ?? LESSONS.find(it => it.id === saved.lesson) ?? LESSONS.find(it => it.id === 'trigger'));
    if (mode === 'solve') open(plan[saved.part] ?? plan[0]);
    if (mode === 'scan') {
      document.body.dataset.stage = stage = 0;
      link('mine');
      $('name').textContent = '給鏡頭看兩次';
      $('kind').textContent = $('count').textContent = '';
      tell('一個角對著鏡頭，一次看三面。整顆翻過來再看一次，就帶你解。');
      canvas.setAttribute('aria-label', '還沒看過的方塊');
      resize();
      look({ yaw: 45, pitch: 35 });
    }
  }

  // ---------- 操作 ----------

  let hush = 0;
  function say(text) { $('toast').textContent = text; clearTimeout(hush); hush = setTimeout(() => { $('toast').textContent = ''; }, 4000); }

  // 拖著轉方向；只是點一下就走一步
  let grab = null;
  canvas.addEventListener('pointerdown', e => { if (mode === 'scan') return; grab = { x: e.clientX, y: e.clientY, ...camera }; canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener('pointermove', e => {
    if (!grab) return;
    const dx = e.clientX - grab.x, dy = e.clientY - grab.y;
    if (!grab.moved && Math.hypot(dx, dy) < 7) return;
    grab.moved = true;
    camera = { yaw: grab.yaw - dx * 0.5, pitch: Math.max(-88, Math.min(88, grab.pitch + dy * 0.5)) };
    aim = { ...camera };
    if (!free) { free = true; $('reset').hidden = false; }
    wake();
  });
  canvas.addEventListener('pointerup', () => { if (grab && !grab.moved) forward(); grab = null; });
  canvas.addEventListener('pointercancel', () => { grab = null; });

  const on = (id, action) => $(id).addEventListener('click', e => { if (e.currentTarget.getAttribute('aria-disabled') !== 'true') action(e); });
  on('play', () => { if (playing) { pause(); refresh(); } else play(); });
  on('next', forward);
  on('prev', backward);
  on('again', () => { pause(); spin = null; pos = 0; follow(); refresh(); });
  on('speed', () => { speed[mode] = (speed[mode] + 1) % SPEEDS.length; save({ speed }); refresh(); });
  on('onward', () => {
    const next = neighbour();
    if (next) open(next); else if (mode === 'learn') setMode('solve'); else watch();
  });
  // 還沒轉就不一樣，是鏡頭認錯；轉到一半才不一樣，照現在的樣子重新帶
  on('differ', () => watch(plan.indexOf(item) ? '' : '到亮一點的地方，把一個角對著鏡頭'));
  for (const id of ['scan-open', 'rescan']) on(id, () => watch());
  on('menu', () => document.body.toggleAttribute('data-menu'));
  on('reset', () => { free = false; follow(); refresh(); });
  on('peek', () => {
    if (free) { free = false; follow(); } else { free = true; look(item.stage > 2 ? { yaw: 0, pitch: 80 } : { yaw: aim.yaw + 180, pitch: -aim.pitch }); }
    refresh();
  });
  on('random', () => begin({ colors: Coach.scramble(n => Math.floor(Math.random() * n)).map(id => SPOTS[id].face) }));

  for (const tab of $('modes').children) {
    tab.addEventListener('click', () => {
      const next = tab.dataset.mode;
      if ((next === 'learn') === (mode === 'learn')) return;
      if (next === 'learn') link('');
      setMode(next);
    });
  }
  // 標籤列用左右鍵換；其他地方：空白鍵播放、左右鍵一步一步
  for (const id of ['tabs', 'modes']) {
    $(id).addEventListener('keydown', e => {
      const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
      if (!step) return;
      e.stopPropagation();
      const list = [...$(id).children], next = (list.indexOf(document.activeElement) + step + list.length) % list.length;
      $(id).children[next].click();
      $(id).children[next].focus();
    });
  }
  addEventListener('keydown', e => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'Escape') document.body.removeAttribute('data-menu');
    if (mode === 'scan') return;
    if (e.key === 'ArrowRight') forward();
    if (e.key === 'ArrowLeft') backward();
    if (e.key === ' ' && !e.target.closest('button, a')) { e.preventDefault(); $('play').click(); }
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden && playing) { pause(); settle(); refresh(); } });
  addEventListener('hashchange', () => {
    if (linked()) mode === 'learn' ? open(linked()) : setMode('learn');
    else if (location.hash === '#mine' && mode === 'learn') setMode('solve');
  });

  // 在 claude.ai 上要透過它的下載功能存檔；直接打開網頁時就是一般的下載連結
  let downloads = null;
  if (window.claude) {
    $('pdf').hidden = true;
    window.claude.use?.('downloads').then(d => { downloads = d; $('pdf').hidden = !d; }).catch(() => {});
  }
  $('pdf').addEventListener('click', async e => {
    if (!downloads) return;
    e.preventDefault();
    say('準備檔案中…');
    try {
      const file = await fetch('manual.pdf');
      if (!file.ok) throw { code: 'fetch_failed' };
      await downloads.save({ filename: $('pdf').download, data: await file.blob() });
      say('已存好，打開 PDF 就能列印。');
    } catch (error) {
      say({
        declined: '已取消下載。', rate_limited: '前一個下載視窗還開著，稍等一下再按。', fetch_failed: '讀不到 PDF，請重新整理頁面再試。',
      }[error?.code] ?? '這裡不能存檔，請改用電腦的瀏覽器打開這一頁。');
    }
  });

  // ---------- 開始 ----------

  function start() {
    setMode(linked() || (saved.mode ?? 'learn') === 'learn' && location.hash !== '#mine' ? 'learn' : 'solve');
    camera = { ...aim };
    draw();                        // 分頁在背景時不會出畫格，先畫好第一張
  }
  start();
  // 頁面更新重新載入時，接回原來的地方
  window.claude?.hot?.snapshot?.(() => saved);
  window.claude?.hot?.ready?.(before => { if (before?.mode) { Object.assign(saved, before); start(); } });
  new ResizeObserver(() => { resize(); draw(performance.now()); }).observe($('stage'));
  addEventListener('resize', fit);
  Promise.resolve(window.uiFonts).then(() => document.fonts?.load('20px Huninn', '上前右2')).then(() => { fit(); wake(); }).catch(() => {});
})();
