/* 一般的 script，不是模組：程式載不下來、或瀏覽器太舊看不懂模組時，也要有說明和重新載入。 */
function fail(text) {
  var $ = function (id) { return document.getElementById(id); };
  $('card').hidden = false; $('intro').hidden = false; $('result').hidden = $('load').hidden = $('go').hidden = true; $('again').hidden = false;
  $('note').setAttribute('role', 'alert'); $('note').textContent = text; $('again').focus();
}
addEventListener('DOMContentLoaded', function () { document.getElementById('again').onclick = function () { location.reload(); }; });
addEventListener('error', function (e) {
  if (window.huntReady) return;
  if (/js\/app\.js/.test(e.target.src)) fail('檔案沒有載完，檢查網路後再試'); else if (/\/(app|game|cubes|spots|view|walk|scene|three\.module\.min)\.js/.test(e.filename)) fail('瀏覽器版本太舊，請更新後再開');
}, true);
