// 入口上的工具清單。要增加一個：照格式加一筆就好，順序就是畫面順序。
// group 是首頁的分類（GROUPS 其中一個）；short 是圖示下的短名稱，最多 5 個字；完整的 name 和 note 放在 title 與報讀文字。
// ai: true 表示要先用專屬連結解鎖，還沒解鎖時圖示右下角有小鎖。
// href 用 # 開頭是這個頁面裡的畫面，其他是網址。
// art 是 200×150 的插圖，bg 是插圖的底色（各工具的代表色，見 STYLE.md）。
export const GROUPS = ['學習', '生活'];
export const TOOLS = [
  { group: '學習', short: '隨身小老師', ai: true, name: '隨身小老師', note: '拍題目，一步一步講解', href: './teacher/', bg: '#4d7361',
    art: '<rect x="22" y="14" width="156" height="104" rx="7" fill="#2c4b3d" stroke="#d8b27a" stroke-width="8"/><g fill="none" stroke="#fff" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"><path d="M50 92 82 42l32 50Z"/><path d="M132 50h26M145 37v26M132 82h26M132 94h26" stroke="#ffd54a"/></g><rect x="58" y="120" width="84" height="9" rx="4" fill="#d8b27a"/><rect x="66" y="113" width="22" height="7" rx="3" fill="#fff"/><rect x="100" y="113" width="16" height="7" rx="3" fill="#ffd54a"/>' },
  { group: '學習', short: '魔術方塊', name: '魔術方塊手冊', note: '看動畫學還原', href: './cube/', bg: '#4f83b8',
    art: (() => {
      const q = (o, u, v, colors) => colors.map((c, i) => { const a = i % 3, b = Math.floor(i / 3), p = (s, t) => `${o[0] + u[0] * s + v[0] * t} ${o[1] + u[1] * s + v[1] * t}`;
        return `<path d="M${p(a + .07, b + .07)}L${p(a + .93, b + .07)}L${p(a + .93, b + .93)}L${p(a + .07, b + .93)}Z" fill="${c}"/>`; }).join('');
      const W = '#fff', R = '#e3342f', G = '#22a552', Y = '#ffd23f', O = '#ff8a1f';
      return '<path d="M100 10 157 40V104L100 136 43 104V40Z" fill="#14181f" stroke="#14181f" stroke-width="7" stroke-linejoin="round"/>'
        + q([100, 10], [19, 10], [-19, 10], [Y, Y, W, Y, Y, Y, O, Y, Y]) + q([43, 40], [19, 10], [0, 21.3], [G, R, G, G, G, G, G, G, W]) + q([100, 70], [19, -10], [0, 21.3], [R, R, G, O, R, R, R, R, R]);
    })() },
  { group: '學習', short: '數學遊樂場', name: '數學遊樂場', note: '拖一拖，看懂大學數學', href: './math/', bg: '#b5527a',
    art: '<path d="M46 18V122H164" fill="none" stroke="#fff" stroke-width="8" stroke-linecap="round" stroke-linejoin="round"/><path d="M46 74C62 14 84 14 100 74S138 134 156 56" fill="none" stroke="#ffd97a" stroke-width="11" stroke-linecap="round"/><circle cx="100" cy="74" r="16" fill="#fffcf8" stroke="#7c3050" stroke-width="6"/>' },
  { group: '學習', short: '英文練習', name: '英文練習', note: '動詞、時態和文法', href: './english/', bg: '#2a8787',
    art: '<path d="M52 20h96a18 18 0 0 1 18 18v52a18 18 0 0 1-18 18H98l-26 26v-26H52a18 18 0 0 1-18-18V38a18 18 0 0 1 18-18Z" fill="#fffcf8"/><text x="100" y="86" text-anchor="middle" font-family="sans-serif" font-size="62" font-weight="700" fill="#1d5f5f">Aa</text>' },
  { group: '生活', short: '圖卡', ai: true, name: '圖卡產生器', note: '拍照或貼文字，整理成圖卡', href: '#cards', bg: '#f6d98a',
    art: '<g transform="translate(-8)"><g transform="rotate(-9 74 78)"><rect x="38" y="20" width="68" height="112" rx="8" fill="#fff"/><rect x="44" y="26" width="56" height="100" rx="4" fill="#a9dcf5"/><path d="M44 104q28-16 56 0v22H44Z" fill="#fff"/><circle cx="72" cy="90" r="17" fill="#ffe9d2"/><path d="m58 80 1-14 10 8ZM86 80l-1-14-10 8Z" fill="#ffe9d2"/><circle cx="66" cy="89" r="2.4"/><circle cx="78" cy="89" r="2.4"/><path d="M52 40h40M58 50h28" stroke="#d6455d" stroke-width="6" stroke-linecap="round"/></g><g transform="rotate(8 142 84)"><rect x="106" y="46" width="76" height="76" rx="8" fill="#fff"/><rect x="112" y="52" width="64" height="64" rx="4" fill="#ff9d4d"/><path d="M126 64h36" stroke="#fff" stroke-width="7" stroke-linecap="round"/><g fill="#e8307f"><path d="M144 110c-13-10-13-24 0-34 13 10 13 24 0 34Z"/><path d="M142 110c-16 0-23-9-24-20 14 0 22 8 24 20ZM146 110c16 0 23-9 24-20-14 0-22 8-24 20Z" fill="#ff8dba"/></g></g></g>' },
  { group: '生活', short: '紫微合盤', ai: true, name: '全家紫微合盤', note: '看命盤、相處和運勢', href: './ziwei/', bg: '#5d4a86',
    art: '<g stroke="#b8a4e0" stroke-width="3"><path d="M58 36 142 46 154 108 52 114ZM58 36l96 72M142 46 52 114" fill="none"/></g><circle cx="58" cy="36" r="17" fill="#ff8466"/><circle cx="142" cy="46" r="13" fill="#f4eefc"/><circle cx="154" cy="108" r="12" fill="#ffd97a"/><circle cx="52" cy="114" r="13" fill="#f4eefc"/><g fill="#fff"><circle cx="22" cy="70" r="2.5"/><circle cx="100" cy="18" r="2.5"/><circle cx="182" cy="72" r="3"/><circle cx="102" cy="134" r="2.5"/><circle cx="180" cy="22" r="2"/></g>' },
  { group: '生活', short: '樂透對獎', name: '樂透對獎', note: '選號碼，開獎自動對', href: './lottery/', bg: '#c2674a',
    art: '<g stroke="#8f4530" stroke-width="3">' + [[62, 98, 27, '#fffcf8', '7'], [138, 98, 27, '#ffd97a', '18'], [100, 52, 31, '#fffcf8', '36']]
      .map(([x, y, r, fill, n]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}"/><text x="${x}" y="${y + 8}" text-anchor="middle" font-family="sans-serif" font-size="23" font-weight="700" fill="#3a2f2a" stroke="none">${n}</text>`).join('') + '</g>' },
  { group: '生活', short: '發票對獎', name: '統一發票對獎', note: '掃一下就知道有沒有中', href: './invoice/', bg: '#8a6a3f',
    art: '<path d="M62 14h76v118l-12.7-9-12.7 9-12.6-9-12.7 9-12.6-9L62 132Z" fill="#fffcf8"/><path d="M76 34h48" stroke="#c9b290" stroke-width="7" stroke-linecap="round"/><text x="100" y="78" text-anchor="middle" font-family="sans-serif" font-size="34" font-weight="700" fill="#5a4222">123</text><circle cx="136" cy="104" r="24" fill="#ffd97a" stroke="#8a6a3f" stroke-width="5"/><path d="m125 104 8 8 14-15" fill="none" stroke="#5a4222" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>' },
  { group: '生活', short: '找魔方', name: '找魔方', note: '在 3D 的家裡找 10 個方塊', href: './hunt/', bg: '#6b7f3a',
    art: '<path d="m124 96 32 32" stroke="#fffcf8" stroke-width="16" stroke-linecap="round"/><circle cx="89" cy="61" r="48" fill="#dfe8c6" stroke="#fffcf8" stroke-width="9"/><rect x="58" y="30" width="62" height="62" rx="7" fill="#14181f"/><rect x="63" y="35" width="16" height="16" rx="3" fill="#ffd23f"/><rect x="81" y="35" width="16" height="16" rx="3" fill="#e3342f"/><rect x="99" y="35" width="16" height="16" rx="3" fill="#fff"/><rect x="63" y="53" width="16" height="16" rx="3" fill="#22a552"/><rect x="81" y="53" width="16" height="16" rx="3" fill="#2f6fd0"/><rect x="99" y="53" width="16" height="16" rx="3" fill="#ff8a1f"/><rect x="63" y="71" width="16" height="16" rx="3" fill="#fff"/><rect x="81" y="71" width="16" height="16" rx="3" fill="#ffd23f"/><rect x="99" y="71" width="16" height="16" rx="3" fill="#22a552"/>' },
];
