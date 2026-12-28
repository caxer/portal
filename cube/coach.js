// 帶解：把手上那顆方塊的顏色讀進來，只用影片的公式一段一段解開。
// 拿法固定黃色朝上、綠色對著自己；要做的事在後面就先「整顆轉」，所以手法永遠和影片一樣在前面、右邊、左邊。
const Coach = (() => {
  const { SPOTS, SOLVED, FACES, spotAt, run } = Cube;
  const NAME = { U: '黃', D: '白', F: '綠', B: '藍', R: '橘', L: '紅' };
  const LESSON = Object.fromEntries(DATA.lessons.map(l => [l.id, l]));

  // ---------- 讀顏色 ----------

  // 20 個會動的塊；格子依固定的旋轉方向排，第一格是黃白面（中間層的邊塊是前後面），這樣才算得出有沒有扭到
  const PIECES = [...new Map(SPOTS.map(s => [s.p.join(), s.p])).values()].filter(p => p.filter(Boolean).length > 1).map(p => {
    const spots = [1, 2, 0].filter(i => p[i]).map(i => spotAt(p, [0, 1, 2].map(k => (k === i ? p[i] : 0))));
    return p[0] * p[1] * p[2] < 0 ? [spots[0], spots[2], spots[1]] : spots;
  });
  const MOVABLE = PIECES.flat();
  // 一塊的顏色依序念出來 → 是哪一塊、轉了幾格
  const KNOWN = new Map(PIECES.flatMap((home, id) => home.map((_, turn) =>
    [home.map((_, i) => SPOTS[home[(i + turn) % home.length]].face).join(''), { id, turn }])));

  function inspect(colors) {
    const state = SOLVED.slice(), place = new Map(), odd = [];
    let twist = 0, flip = 0;
    PIECES.forEach((spots, at) => {
      const known = KNOWN.get(spots.map(s => colors[s]).join(''));
      if (!known) return odd.push(...spots);
      if (place.has(known.id)) odd.push(...spots, ...PIECES[place.get(known.id)]);
      place.set(known.id, at);
      spots.forEach((s, i) => { state[s] = PIECES[known.id][(i + known.turn) % spots.length]; });
      if (spots.length === 3) twist += known.turn; else flip += known.turn;
    });
    if (odd.length) return { why: 'odd', spots: [...new Set(odd)] };
    if (twist % 3) return { why: 'twist', spots: [] };
    if (flip % 2) return { why: 'flip', spots: [] };
    // 兩塊互換轉不出來：全部的塊要能用偶數次互換排回去
    let even = true;
    const seen = new Set();
    for (const id of place.keys()) for (let k = id, n = 0; !seen.has(k); k = place.get(k), n++) { seen.add(k); if (n) even = !even; }
    return even ? { state } : { why: 'swap', spots: [] };
  }

  // 顏色多了誰、少了誰（每種顏色除了中心各 8 格）
  function tally(colors) {
    const over = [], under = [];
    for (const f of Object.keys(FACES)) {
      const extra = MOVABLE.filter(i => colors[i] === f).length - 8;
      for (let k = 0; k < Math.abs(extra); k++) (extra > 0 ? over : under).push(f);
    }
    return { over, under };
  }

  // 改掉哪幾格就說得通：數量不對試著改一、兩格，數量對就試著交換兩格
  function suspects(colors, { over, under }) {
    const found = new Set(), having = f => MOVABLE.filter(i => colors[i] === f);
    const attempt = (...changes) => {
      const next = colors.slice();
      for (const [i, f] of changes) next[i] = f;
      if (inspect(next).state) for (const [i] of changes) found.add(i);
    };
    if (over.length === 1) having(over[0]).forEach(i => attempt([i, under[0]]));
    if (over.length === 2) {
      for (const a of having(over[0])) for (const b of having(over[1])) {
        if (a === b) continue;
        attempt([a, under[0]], [b, under[1]]);
        attempt([a, under[1]], [b, under[0]]);
      }
    }
    if (!over.length) MOVABLE.forEach((a, k) => MOVABLE.slice(k + 1).forEach(b => colors[a] !== colors[b] && attempt([a, colors[b]], [b, colors[a]])));
    return [...found];
  }

  const WHY = {
    odd: '不會有這樣的一塊，圈起來的再看一次。',
    twist: '這樣轉不回來：有一個角塊的顏色填錯順序，或是被扭過。',
    flip: '這樣轉不回來：有一個邊塊的兩個顏色填反了，或是被拆過。',
    swap: '這樣轉不回來：有兩塊的顏色填錯位置，或是被拆過。',
  };

  // 54 格的顏色（U D F B R L）→ { state }；說不通就回 { text, spots }，spots 是要再看一次的格子
  function read(colors) {
    const result = inspect(colors);
    if (result.state) return result;
    const count = tally(colors), spots = suspects(colors, count);
    const names = list => [...new Set(list)].map(f => NAME[f] + '色').join('、');
    const wrong = count.over.length ? `${names(count.over)}太多、${names(count.under)}太少，` : '';
    if (spots.length && spots.length <= 6) return { text: `${wrong}圈起來的再看一次。`, spots };
    return { text: wrong ? `${wrong}再看一次圈起來的。` : WHY[result.why], spots: result.spots };
  }

  // ---------- 共用 ----------

  // 上層和整顆轉的方向：U、y 每轉一下，前→左→後→右；底層相反
  const ROUND = ['F', 'L', 'B', 'R'];
  const side = v => ROUND.findIndex(f => FACES[f][0] === v[0] && FACES[f][2] === v[2]);
  const turn = (letter, k) => [[], [letter], [letter + '2'], [letter + "'"]][(k % 4 + 4) % 4];
  const where = (S, sticker) => SPOTS[S.indexOf(sticker)];
  const faceAt = (S, spot) => SPOTS[S[spot]].face;
  // 整顆轉要重新找位置，比轉一層麻煩一點
  const price = moves => moves.reduce((sum, t) => sum + (t[0] === 'y' ? 1.2 : 1), 0);

  const SAY = {
    U: '左', "U'": '右', U2: '左左', D: '底右', "D'": '底左', D2: '底2', y: '轉左', "y'": '轉右', y2: '轉2',
    F2: '前2', R2: '上2', "R2'": '下2', L2: '下2', "L2'": '上2', R: '上', "R'": '下', L: '下', "L'": '上',
  };
  const chunk = (label, moves, say = moves.map(t => SAY[t]), view = 'front') => ({ label, moves, say, view });
  const movesOf = chunks => chunks.flatMap(c => c.moves);
  const steps = chunks => chunks.filter(c => c.moves.length);

  // ---------- 第 1 關 白色十字 ----------

  const WHITES = ['F', 'R', 'B', 'L'].map(f => {
    const p = [FACES[f][0], -1, FACES[f][2]];
    return { name: `${NAME[f]}白邊`, color: NAME[f] + '色', white: spotAt(p, FACES.D), tint: spotAt(p, FACES[f]), centre: spotAt(FACES[f], FACES[f]) };
  });
  const placed = (S, e) => where(S, e.white).face === 'D' && where(S, e.tint).face === where(S, e.centre).face;

  // 把一個白邊放到底面的幾種做法
  function crossWays(S, e) {
    const { p, n, face } = where(S, e.white);
    const home = side(where(S, e.centre).n), here = side(p[1] ? p : n);
    // 在後面就先整顆轉到右邊或左邊
    const aside = k => (k === 2 ? [1, 3] : [0]);
    const down = k => ({ F: 'F2', R: "R2'", L: 'L2' })[ROUND[k % 4]], up = k => ({ F: 'F2', R: 'R2', L: "L2'" })[ROUND[k % 4]];
    if (face === 'U') {
      return aside(home).map(j => ({
        kind: '基本型 1', look: `${e.name}的白色朝上：轉到${e.color}中心的上面，再往下轉兩下。`,
        chunks: [chunk('整顆轉', turn('y', j)), chunk('對齊中心', turn('U', home - here)), chunk('轉下去', [down(home + j)])],
      }));
    }
    if (p[1] === 1) {
      const y = chunk('整顆轉', turn('y', -home)), look = `${e.name}的白色朝旁邊：撥到${e.color}中心的`;
      return [
        { kind: '基本型 2', look: `${look}右上方，再做「下下上」。`, chunks: [y, chunk('放到右上方', turn('U', 3 - here + home)), chunk('下下上', ["R'", 'F', 'R'], ['下', '下', '上'])] },
        { kind: '基本型 2 左手', look: `${look}左上方，左手做「下下上」。`,
          chunks: [y, chunk('放到左上方', turn('U', 1 - here + home), undefined, 'left'), chunk('左手下下上', ['L', "F'", "L'"], ['下', '下', '上'], 'left')] },
      ];
    }
    if (p[1] === 0) {
      const right = (side(p.map((v, i) => v - n[i])) - here + 4) % 4 === 3;
      const k = home - here - (right ? 3 : 1), view = right ? 'front' : 'left';
      return [{
        kind: '動十字', look: `${e.name}在中間層：${k % 4 ? '轉底層去接它' : '直接往下轉'}，白色就到底面。`,
        chunks: [chunk('整顆轉', turn('y', -here)), chunk('底層撥開', turn('D', k), undefined, view), chunk('放下去', [right ? "R'" : 'L'], undefined, view), chunk('撥回來', turn('D', -k), undefined, view)],
      }];
    }
    return aside(here).flatMap(j => {
      const lift = [chunk('整顆轉', turn('y', j)), chunk('拿上來', [up(here + j)])];
      return crossWays(run(S, movesOf(lift)), e).map(way => ({ kind: '放錯了', look: `${e.name}放錯了：先轉兩下拿上來，再放好。`, chunks: [...lift, ...way.chunks] }));
    });
  }

  function planCross(S) {
    let best = null;
    const search = (now, parts, cost) => {
      if (best && cost >= best.cost) return;
      const left = WHITES.filter(e => !placed(now, e));
      if (!left.length) { best = { parts, cost }; return; }
      for (const e of left) for (const way of crossWays(now, e)) {
        const chunks = steps(way.chunks), moves = movesOf(chunks);
        search(run(now, moves), [...parts, {
          stage: 1, name: e.name, kind: way.kind, look: way.look, done: `${e.name}放好了`, chunks, rings: [e.white, e.tint],
        }], cost + price(moves));
      }
    };
    // 先看底層轉一轉能不能多對好幾個
    const good = k => WHITES.filter(e => placed(run(S, turn('D', k)), e)).length;
    for (const k of [0, 1, 2, 3]) {
      if (k && good(k) <= good(0)) continue;
      const first = turn('D', k);
      search(run(S, first), k ? [{
        stage: 1, name: '轉底層', kind: '', look: `底層轉一下，${good(k)} 個白邊就和中心同色。`, done: `對好 ${good(k)} 個`, chunks: [chunk('對齊中心', first)], rings: [],
      }] : [], price(first));
    }
    return best.parts;
  }

  // ---------- 第 2 關 前兩層 ----------

  // 四個槽：右前、左前、左後、右後（整顆轉 y 的順序）
  const SLOTS = [[1, 1], [-1, 1], [-1, -1], [1, -1]].map(([x, z], k) => {
    const corner = [x, -1, z], edge = [x, 0, z];
    const colors = [z > 0 ? 'F' : 'B', x > 0 ? 'R' : 'L'];
    const faces = p => SOLVED.filter(i => SPOTS[i].p.join() === p.join());
    return {
      name: colors.map(f => NAME[f]).join('') + '對', corner: spotAt(corner, FACES.D), edge: spotAt(edge, FACES[ROUND[k]]),
      stickers: [...faces(corner), ...faces(edge)],
    };
  });
  // 整顆轉過以後，第 k 對的槽現在在第幾個位置
  const slotNow = (S, k) => (k + side(where(S, spotAt(FACES.F, FACES.F)).n)) % 4;
  const settled = (S, k) => {
    const goal = SLOTS[slotNow(S, k)];
    return S.indexOf(SLOTS[k].corner) === goal.corner && S.indexOf(SLOTS[k].edge) === goal.edge;
  };

  // 一次能做的事：上層擺好位置，再用右手（空槽在右前）或左手（空槽在左前）做一輪「上、撥、下」；或整顆轉
  const ACTIONS = [];
  for (const hand of [0, 1]) for (const x of [3, 1, 2]) for (const a of [0, 3, 1, 2]) {
    const core = hand ? ["L'", ...turn('U', x), 'L'] : ['R', ...turn('U', x), "R'"];
    // 一步算 10 分，轉兩下多 1 分、左手多 1 分：步數一樣時，先選影片示範的轉法
    ACTIONS.push({ hand, x, a, y: 0, moves: [...turn('U', a), ...core], core, cost: [30, 40, 41, 40][a] + (x === 2) + hand });
  }
  for (const y of [1, 3, 2]) ACTIONS.push({ y, moves: turn('y', y), cost: 12 });
  // from[i]：做完之後在第 i 格的貼紙，原本在哪一格
  for (const act of ACTIONS) act.from = run(SOLVED, act.moves);

  // 從放好的樣子往回推，算出每一種樣子最省的下一步。
  // locked 是其他已經放好的槽（相對目標槽往左數第幾個），那些槽不能動；最後一輪只能是影片的四種基本型
  const TABLES = new Map();
  const code = (c, e, t) => (c * 54 + e) * 4 + t;
  function table(locked) {
    if (TABLES.has(locked)) return TABLES.get(locked);
    const cost = new Int16Array(54 * 54 * 4).fill(32767), next = new Int8Array(54 * 54 * 4).fill(-1), queue = [[]];
    SLOTS.forEach((s, t) => { const k = code(s.corner, s.edge, t); cost[k] = 0; queue[0].push(k); });
    for (let d = 0; d < queue.length; d++) for (const key of queue[d] ?? []) {
      if (cost[key] !== d) continue;
      const t = key % 4, e = (key - t) / 4 % 54, c = Math.floor(key / 216);
      ACTIONS.forEach((act, i) => {
        if (d === 0 && (act.y || act.x === 2)) return;
        const before = (t - act.y + 4) % 4;
        if (!act.y && locked & (1 << (act.hand - t + 4) % 4)) return;
        const k = code(act.from[c], act.from[e], before), total = d + act.cost;
        if (total < cost[k]) { cost[k] = total; next[k] = i; (queue[total] ??= []).push(k); }
      });
    }
    TABLES.set(locked, { cost, next });
    return TABLES.get(locked);
  }

  const HANDS = [{ 3: '右手配對', 1: '右手分離' }, { 1: '左手配對', 3: '左手分離' }];
  function pairWay(S, k, locked) {
    const s = SLOTS[k], { cost, next } = table(locked), acts = [];
    const at = () => code(now.indexOf(s.corner), now.indexOf(s.edge), slotNow(now, k));
    let now = S;
    const total = cost[at()], chunks = [];
    while (cost[at()]) { const act = ACTIONS[next[at()]]; acts.push(act); now = run(now, act.moves); }
    const rounds = acts.filter(a => !a.y).length;
    let round = 0;
    now = S;
    for (const act of acts) {
      if (act.y) { chunks.push(chunk('整顆轉', act.moves)); now = run(now, act.moves); continue; }
      round++;
      const stuck = [s.corner, s.edge].some(i => where(now, i).p[1] < 1), view = act.hand ? 'left' : 'front';
      const label = round === rounds ? HANDS[act.hand][act.x] : stuck ? '拿到頂層' : round === rounds - 1 ? '組成基本型' : '分離';
      if (act.a) chunks.push(chunk('擺好', turn('U', act.a), undefined, view));
      chunks.push(chunk(label, act.core, undefined, view));
      now = run(now, act.moves);
    }
    // 這一對現在是哪一種情況
    const c = where(S, s.corner), e = where(S, s.edge);
    const top = p => faceAt(S, spotAt(p, FACES.U));
    let kind, look;
    const stuck = c.p[1] < 1 && e.p[1] < 1 ? '兩塊都' : c.p[1] < 1 ? '角塊' : e.p[1] < 1 ? '邊塊' : '';
    if (stuck) [kind, look] = ['拿到頂層', `${stuck}卡在槽裡：先拿到上層，再放進對的槽。`];
    else if (rounds === 1) [kind, look] = [HANDS[acts.at(-1).hand][acts.at(-1).x], '已經是基本型：擺好位置，直接放進槽裡。'];
    else if (c.face === 'U') [kind, look] = ['頂有白色', '角塊的白色朝上：先組成基本型，再放進槽裡。'];
    else if (Math.abs(c.p[0] - e.p[0]) + Math.abs(c.p[2] - e.p[2]) === 1) [kind, look] = ['分離', '兩塊黏錯了：先把它們分開，再放進槽裡。'];
    else if (top(c.p) === top(e.p)) [kind, look] = ['頂色相同', '兩塊的頂色一樣：先組成基本型，再放進槽裡。'];
    else [kind, look] = ['頂色不同', '兩塊的頂色不一樣：先組成基本型，再放進槽裡。'];
    return { total, part: { stage: 2, name: s.name, kind, look, done: `${s.name}放好了`, chunks, rings: s.stickers } };
  }

  function planPairs(S) {
    let best = null;
    const search = (now, parts, cost) => {
      if (best && cost >= best.cost) return;
      const ready = SLOTS.map((_, k) => settled(now, k));
      if (ready.every(Boolean)) { best = { parts, cost }; return; }
      ready.forEach((ok, k) => {
        if (ok) return;
        const locked = [1, 2, 3].reduce((bits, o) => bits | (ready[(k + o) % 4] ? 1 << o : 0), 0);
        const { total, part } = pairWay(now, k, locked);
        search(run(now, movesOf(part.chunks)), [...parts, part], cost + total);
      });
    };
    search(S, [], 0);
    return best.parts;
  }

  // ---------- 第 3、4 關 上層 ----------

  const TOP = [-1, 0, 1].flatMap(x => [-1, 0, 1].map(z => spotAt([x, 1, z], FACES.U)));
  const yellowCross = S => TOP.every(i => SPOTS[i].kind === 3 || faceAt(S, i) === 'U');
  const yellowTop = S => TOP.every(i => faceAt(S, i) === 'U');
  // 車燈：上排左右兩個角同色
  const lamp = (S, f) => {
    const [a, b] = SOLVED.filter(i => SPOTS[i].face === f && SPOTS[i].p[1] === 1 && SPOTS[i].kind === 3);
    return faceAt(S, a) === faceAt(S, b);
  };
  const cornersRight = S => ROUND.every(f => lamp(S, f));
  const cornersHome = S => SOLVED.every(i => SPOTS[i].kind !== 3 || faceAt(S, i) === faceAt(S, spotAt(FACES[SPOTS[i].face], FACES[SPOTS[i].face])));
  const solved = S => SOLVED.every(i => faceAt(S, i) === faceAt(S, spotAt(FACES[SPOTS[i].face], FACES[SPOTS[i].face])));

  // 先轉到公式要的方向，再套公式；一個個試，做完符合目標的就是它
  function useLesson(S, letter, label, ids, goal, lead = []) {
    let best = null;
    for (const k of [0, 3, 1, 2]) for (const id of ids) {
      const lesson = LESSON[id], ready = [...lead, chunk(label, turn(letter, k))];
      const cost = price(movesOf([...ready, ...lesson.chunks]));
      if ((!best || cost < best.cost) && goal(run(S, movesOf([...ready, ...lesson.chunks])))) best = { cost, lesson, ready: steps(ready) };
    }
    const { lesson, ready } = best;
    return {
      stage: lesson.stage, name: lesson.name, kind: '', look: lesson.look, done: lesson.done, chunks: [...ready, ...lesson.chunks],
      rings: [], compare: lesson.compare, cycles: lesson.cycles, from: movesOf(ready).length,
    };
  }

  function solve(start) {
    const parts = [];
    let S = start;
    const add = list => { for (const part of list) { parts.push({ ...part, state: S }); S = run(S, movesOf(part.chunks)); } };
    const ids = prefix => DATA.lessons.filter(l => l.id.startsWith(prefix)).map(l => l.id);
    const edges = ['oll-line', 'oll-angle', 'oll-dot'];
    add(planCross(S));
    add(planPairs(S));
    if (!yellowCross(S)) add([useLesson(S, 'U', '擺好方向', edges, yellowCross)]);
    if (!yellowTop(S)) add([useLesson(S, 'U', '擺好方向', ids('oll-').filter(id => !edges.includes(id)), yellowTop)]);
    if (!cornersRight(S)) add([useLesson(S, 'U', '車燈放左邊', ['pll-t', 'pll-y'], cornersRight)]);
    if (!solved(S)) {
      const align = chunk('對齊中心', [0, 1, 2, 3].map(k => turn('U', k)).find(moves => cornersHome(run(S, moves))));
      const last = solved(run(S, align.moves))
        ? { stage: 4, name: '對齊', kind: '', look: '上層轉到和中心同色，就完成了。', chunks: [align], rings: [] }
        : useLesson(S, 'y', '擺好方向', ['pll-u-cw', 'pll-u-ccw', 'pll-z', 'pll-h'], solved, [align]);
      add([last]);
    }
    // 寧可不給答案，也不要帶錯
    if (!solved(S)) throw new Error('解不開');
    // 有時候前面幾步做完就剛好全部對好，所以最後一段是誰不一定
    if (parts.length) parts.at(-1).done = '全部完成！';
    return parts;
  }

  const scramble = random => {
    let S = SOLVED;
    for (let i = 0; i < 40; i++) S = run(S, ['UDFBRL'[random(6)] + ['', "'", '2'][random(3)]]);
    return S;
  };

  return { NAME, PIECES, MOVABLE, read, solve, solved, scramble };
})();
