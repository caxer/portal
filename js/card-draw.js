// 把 Claude 的回覆變成圖卡：圖是 SVG，字由網頁用字型排進 Claude 指定的框，所以不會有錯字，改字也不用重畫。
import { LOOK, SIZE } from './card-prompt.js?v=e7152d5b64672096';

const TAIL = ',Huninn,"PingFang TC","Microsoft JhengHei",sans-serif', NOSTART = '，。、！？：；）」』…～,.!?:;)';
/* [字型, 一般粗細, 粗體粗細, Google 字型的名稱] */
const FONT = {
  round: ['"Chiron GoRound TC"', 500, 900, 'Chiron+GoRound+TC:wght@500;900'],
  kai: ['"LXGW WenKai TC"', 400, 700, 'LXGW+WenKai+TC:wght@400;700'],
  sans: ['"Noto Sans TC"', 500, 900, 'Noto+Sans+TC:wght@500;900'],
};

export class Oops extends Error {}

/* ---------- 讀 Claude 的回覆 ---------- */

const plain = text => text.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
const color = (value, other) => /^#[0-9a-f]{6}$/i.test(value || '') ? value : other;
/** 回覆的格式見 card-prompt.js 的「輸出格式」。 */
export function parse(reply, o) {
  const S = SIZE[o.size], from = reply.indexOf('<svg'), to = reply.lastIndexOf('</svg>');
  if (from < 0 || to < from) throw new Oops('這次的圖沒有畫完，請再按一次「整理成圖卡」。');
  const doc = new DOMParser().parseFromString(reply.slice(from, to + 6), 'image/svg+xml');
  if (doc.querySelector('parsererror')) throw new Oops('這次的圖畫壞了，請再按一次「整理成圖卡」。');
  doc.querySelectorAll('t,text,image,script,style,foreignObject').forEach(node => node.remove());
  for (const [name, value] of Object.entries({ width: S.w, height: S.h, viewBox: `0 0 ${S.w} ${S.h}` })) doc.documentElement.setAttribute(name, value);
  const texts = [...reply.matchAll(/<t\s([^>]*)>([\s\S]*?)<\/t>/g)].map(([, attributes, text]) => {
    const get = Object.fromEntries([...attributes.matchAll(/([a-z]+)="([^"]*)"/g)].map(([, name, value]) => [name, value]));
    const x = +get.x || 0, y = +get.y || 0, main = color(get.color, '#4a2f27');
    return { x, y, w: +get.w || S.w - x, h: +get.h || 80, size: +get.size || 38, color: main, key: color(get.key, main), mark: color(get.mark, ''), outline: color(get.outline, ''), center: get.align === 'center', bold: get.bold === '1', text: plain(text.trim()) };
  }).filter(one => one.text);
  if (!texts.length) throw new Oops('這次的圖卡沒有字，請再按一次「整理成圖卡」。');
  const title = texts.reduce((big, one) => one.size > big.size ? one : big).text.replace(/\*\*/g, '');
  return { id: Date.now(), size: o.size, style: o.style, title, texts, left: plain((reply.match(/<left>([\s\S]*?)<\/left>/)?.[1] || '').trim()), svg: new XMLSerializer().serializeToString(doc) };
}

/* ---------- 排字 ---------- */

/** 斷行：英數字和 keys 裡的詞不拆開，標點不放在行首。 */
function split(c, text, max, keys = []) {
  const whole = keys.filter(key => c.measureText(key).width <= max).map(key => key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')), pieces = new RegExp([...whole, "[A-Za-z0-9'’\\-]+", '\\s+', '.'].join('|'), 'gu'), out = [];
  for (const para of text.split('\n')) {
    let line = '';
    for (const piece of para.match(pieces) || []) {
      if (line && c.measureText(line + piece).width > max) {
        if (NOSTART.includes(piece)) { line += piece; continue; }
        out.push(line.trimEnd()); line = piece.trim() ? piece : '';
      } else line += piece;
    }
    if (line.trim()) out.push(line.trimEnd());
  }
  return out;
}
/** 每一行差不多長。 */
function balanced(c, text, max, keys) {
  const base = split(c, text, max, keys); if (base.length < 2) return base;
  let best = base;
  for (let w = max * 0.95; w > max * 0.4; w *= 0.95) { const lines = split(c, text, w, keys); if (lines.length > base.length) break; best = lines; }
  return best;
}
/** 一個框：太長就縮小，在框裡上下置中；星號夾起來的字換顏色。 */
function put(c, one, [family, normal, bold]) {
  const keys = [...one.text.matchAll(/\*\*(.+?)\*\*/g)].map(found => found[1]), text = one.text.replace(/\*\*/g, ''), cut = one.center ? balanced : split;
  let s = one.size, lines;
  for (; ; s *= 0.97) {
    c.font = `${one.bold ? bold : normal} ${s}px ${family}${TAIL}`; lines = cut(c, text, one.w, keys);
    if (s < 20 || lines.length * s * 1.36 <= one.h * 1.06 && lines.every(line => c.measureText(line).width <= one.w + s * 0.6)) break;
  }
  let y = one.y + (one.h - lines.length * s * 1.4) / 2 + s * 0.7;
  for (const line of lines) {
    let x = one.center ? one.x + (one.w - c.measureText(line).width) / 2 : one.x;
    const base = y + s * 0.37;
    if (one.outline) { c.save(); c.shadowColor = one.color + '99'; c.shadowBlur = s * 0.07; c.strokeStyle = one.outline; c.lineWidth = s * 0.22; c.strokeText(line, x, base); c.restore(); }
    let rest = line;
    while (rest) {
      const next = keys.map(key => [rest.indexOf(key), key]).filter(([at]) => at >= 0).sort((a, b) => a[0] - b[0])[0], part = !next ? rest : next[0] ? rest.slice(0, next[0]) : next[1], on = next?.[0] === 0, wide = c.measureText(part).width;
      if (on && one.mark) { c.fillStyle = one.mark; c.beginPath(); (c.roundRect || c.rect).call(c, x - s * 0.08, y - s * 0.58, wide + s * 0.16, s * 1.16, s * 0.26); c.fill(); }
      c.fillStyle = on ? one.key : one.color; c.fillText(part, x, base); x += wide; rest = rest.slice(part.length);
    }
    y += s * 1.4;
  }
}

/* 2026-12 以前的舊圖卡：只有大字和小字，排在上半部 */
const OLD = { cute: { t: '400 {s}px Huninn', b: '400 {s}px Huninn', tmax: 210, bmax: 78 }, elder: { t: '900 {s}px "Noto Sans TC"', b: '900 {s}px "Noto Sans TC"', tmax: 260, bmax: 92 } };
function putOld(c, card, T) {
  const F = OLD[card.style], title = card.title.trim(), body = card.body.trim(), font = (kind, s) => F[kind].replace('{s}', s) + ',"PingFang TC","Microsoft JhengHei",sans-serif';
  let ts = F.tmax, bs = F.bmax, tl = [], bl = [], h = 0;
  for (; ;) {
    c.font = font('t', ts); tl = balanced(c, title, T.w); const wideT = tl.some(line => c.measureText(line).width > T.w * 1.04);
    c.font = font('b', bs); bl = body ? balanced(c, body, T.w) : []; const wideB = bl.some(line => c.measureText(line).width > T.w * 1.06);
    h = tl.length * ts * 1.2 + (bl.length ? ts * 0.22 + bl.length * bs * 1.42 : 0);
    if (h <= T.h && !wideT && !wideB && tl.length <= 3 || ts < 34) break;
    if (h <= T.h && !wideT && wideB) bs *= 0.95; else { ts *= 0.95; if (bs > ts * 0.42 || h > T.h * 1.15) bs = Math.max(bs * 0.97, 30); }
  }
  let y = T.y + Math.max(0, (T.h - h) / 2);
  c.textAlign = 'center'; c.textBaseline = 'middle';
  const line = (text, kind, s, step, ink) => {
    y += step / 2; c.font = font(kind, s); const x = T.x + T.w / 2;
    c.save(); c.shadowColor = '#0004'; c.shadowBlur = s * 0.08; c.shadowOffsetY = s * 0.045; c.lineWidth = s * (card.style === 'elder' ? 0.2 : 0.17); c.strokeStyle = card.outline; c.strokeText(text, x, y); c.restore();
    c.fillStyle = ink; c.fillText(text, x, y); y += step / 2;
  };
  for (const text of tl) line(text, 't', ts, ts * 1.2, card.titleColor);
  y += ts * 0.22; for (const text of bl) line(text, 'b', bs, bs * 1.42, card.bodyColor);
}

/* ---------- 合成 ---------- */

const sheets = {};
/** 圖卡專用的字型，第一次要畫時才載入；連不上就用手機內建的字型。 */
const sheet = name => sheets[name] ??= new Promise(done => {
  const link = document.createElement('link'); link.rel = 'stylesheet'; link.href = `https://fonts.googleapis.com/css2?family=${name}&display=swap`;
  link.onload = link.onerror = done; setTimeout(done, 5000); document.head.append(link);
});
const ready = (font, text) => document.fonts.load(font, text).catch(() => {});

/** 回傳 JPG 的 Blob。 */
export async function render(card) {
  const S = SIZE[card.size], font = FONT[LOOK[card.style]?.font] || FONT.round, words = card.texts ? card.texts.map(one => one.text).join('') : card.title + card.body;
  await window.uiFonts; // 字型的樣式表不擋畫面，先等它，才不會用錯字型畫
  if (card.texts) await sheet(font[3]);
  const loading = card.texts ? [font[1], font[2]].map(weight => ready(`${weight} 60px ${font[0]}`, words)) : [ready(OLD[card.style].t.replace('{s}', 60), words)];
  await Promise.race([Promise.all(loading), new Promise(done => setTimeout(done, 5000))]);
  const canvas = document.createElement('canvas'); canvas.width = S.w; canvas.height = S.h;
  const c = canvas.getContext('2d'); c.fillStyle = '#fff'; c.fillRect(0, 0, S.w, S.h); c.lineJoin = 'round';
  const image = new Image(); image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(card.svg); await image.decode();
  c.drawImage(image, 0, 0, S.w, S.h);
  if (card.texts) for (const one of card.texts) put(c, one, font); else putOld(c, card, S.text);
  return new Promise((done, fail) => canvas.toBlob(blob => blob ? done(blob) : fail(Error('blob')), 'image/jpeg', 0.93));
}
