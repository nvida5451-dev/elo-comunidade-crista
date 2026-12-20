// Área "Baixar o aplicativo": aparece no navegador comum, mas some
// quando a pessoa já está dentro do aplicativo instalado (TWA/PWA).
// Os elementos começam escondidos (hidden) e só aparecem depois da
// detecção, para não piscar dentro do app.
(function () {
  "use strict";
  function insideApp() {
    if (document.referrer && document.referrer.indexOf("android-app://") === 0) return true;
    if (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches) return true;
    if (window.navigator && window.navigator.standalone) return true;
    return false;
  }
  function reveal() {
    if (insideApp()) return;
    document.querySelectorAll("[data-app-download]").forEach(function (el) {
      el.hidden = false;
    });
  }
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", reveal);
  } else {
    reveal();
  }
})();
