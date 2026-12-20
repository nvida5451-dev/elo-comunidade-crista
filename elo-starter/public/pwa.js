// Registra o service worker do ELO (instalação na tela inicial).
// Fica em arquivo próprio porque a política de segurança do site
// (CSP script-src 'self') bloqueia script inline no HTML.
if ("serviceWorker" in navigator) {
  window.addEventListener("load", function () {
    navigator.serviceWorker.register("/sw.js").catch(function () {
      // Sem service worker o site continua funcionando normalmente.
    });
  });
}
