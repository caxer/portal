// 數學遊樂場的外殼：提供 math-playground/ 模組要的 ctx（store、scrollTop），以及手機上的「選課」選單。
// 寬螢幕（960px 起，和模組、style.css 一致）課程列在左邊，不用選單。
(() => {
const PREFIX = 'math-app.'; // 同網域還有別的站，鍵都加前綴
const store = {
  get(key, fallback) { try { return JSON.parse(localStorage.getItem(PREFIX + key)) ?? fallback; } catch { return fallback; } },
  set(key, value) { try { localStorage.setItem(PREFIX + key, JSON.stringify(value)); } catch {} },
};
const menu = document.getElementById('menu'), side = document.getElementById('lessons'), content = document.getElementById('content');
const wide = matchMedia('(min-width: 960px)');

function showMenu(open) {
  if (open === document.body.classList.contains('menu-open')) return;
  document.body.classList.toggle('menu-open', open);
  menu.setAttribute('aria-expanded', String(open));
  menu.textContent = open ? '關閉' : '選課';
  content.inert = open;
  if (!open) return;
  // 打開就看得到目前這一課
  const current = side.querySelector('[aria-pressed=true]'), group = current.closest('details');
  for (const details of side.querySelectorAll('details')) details.open = details === group;
  current.scrollIntoView({ block: 'center' });
}
menu.addEventListener('click', () => showMenu(menu.getAttribute('aria-expanded') !== 'true'));
document.addEventListener('keydown', event => { if (event.key === 'Escape' && document.body.classList.contains('menu-open')) { showMenu(false); menu.focus(); } });
wide.addEventListener('change', () => showMenu(false));

/* 舊網站也有數學遊樂場，同網域讀得到它的紀錄：第一次打開、這裡又還沒選過課時帶進來一次。只讀，不改那一份。 */
(() => {
  try {
    if (store.get('imported', false)) return;
    const old = JSON.parse(localStorage.getItem('class-share:math') ?? 'null'), own = store.get('math', null);
    if (old && typeof old === 'object' && !(own && own.lesson !== 'map' && MathPlayground.lessonById(own.lesson))) {
      const lesson = MathPlayground.lessonById(old.lesson) ? old.lesson : 'map', route = MP.paths.some(path => path.id === old.route && path.ids.includes(lesson)) ? old.route : '';
      if (lesson !== 'map' || old.projector === true) store.set('math', { lesson, route, projector: old.projector === true });
    }
  } catch {} // 讀不到或壞掉：當作沒有
  store.set('imported', true);
})();

const ctx = { store, scrollTop() { showMenu(false); window.scrollTo({ top: 0, behavior: 'instant' }); } };
MathPlayground.controls(side, ctx);
MathPlayground.render(content, ctx);
})();
