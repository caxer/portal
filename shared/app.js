// 所有 app 共用：載入網頁字型。用 <script defer src="../shared/app.js"></script> 引用。
// 字型的樣式表很大，寫在 head 會讓整頁空白等它；先當成列印用的載入，好了才套用（iPhone 連程式後加的樣式表也會等）。
// window.uiFonts：樣式表好了、失敗或等 5 秒就完成，要在 canvas 上寫字的先等它。
window.uiFonts = new Promise(done => {
  const link = document.createElement('link');
  Object.assign(link, { rel: 'stylesheet', media: 'print', href: 'https://fonts.googleapis.com/css2?family=Huninn&family=Noto+Sans+TC:wght@400;700;900&display=swap' });
  link.onload = () => { link.media = 'all'; done(); };
  link.onerror = done;
  setTimeout(done, 5000);
  document.head.append(link);
});
