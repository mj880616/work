// BUG-공유링크멈춤: "불러오는 중…" must never stay forever. This classic script (no module, old-browser syntax: Samsung Internet
// on Chromium 7x) runs even when share.js or one of its files cannot load. Once share.js has drawn (aria-busy removed) it does nothing.
// It shows the failure notice at once when the module script reports a load error, and after 20 seconds if nothing was drawn.
(function () {
  'use strict';
  var WAIT_MS = 20000;
  var done = false;
  function main() { return document.getElementById('srMain'); }
  function stuck() { var m = main(); return !!m && m.getAttribute('aria-busy') === 'true'; }
  function fail() {
    if (done || !stuck()) return;
    done = true;
    var m = main();
    while (m.firstChild) m.removeChild(m.firstChild);
    var box = document.createElement('section');
    box.className = 'sr-closed';
    var h = document.createElement('h1');
    h.className = 'sr-title';
    h.textContent = '페이지를 불러오지 못했어요';
    var p = document.createElement('p');
    p.textContent = '인터넷 연결을 확인하고 다시 열어 주세요. 계속 안 열리면 링크를 보낸 사람에게 다시 받아 주세요.';
    box.appendChild(h);
    box.appendChild(p);
    m.appendChild(box);
    m.removeAttribute('aria-busy');
  }
  var module = document.querySelector('script[type="module"]');
  if (module) module.addEventListener('error', fail);
  window.setTimeout(fail, WAIT_MS);
})();
