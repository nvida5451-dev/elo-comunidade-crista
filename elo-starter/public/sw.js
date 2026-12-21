// Service worker do ELO — cache básico e seguro.
//
// Regras:
// - NUNCA cacheia /api (dados da comunidade e da conta são pessoais).
// - NUNCA cacheia páginas HTML (comunidade, login, perfil etc.).
// - Só guarda arquivos estáticos públicos (CSS, JS, ícones, manifest),
//   para o app instalado abrir rápido.
// - Sem internet, mostra um aviso simples em vez da tela de erro
//   do navegador.

const CACHE = "elo-estatico-v7";
const ESTATICOS = [
  "/styles.css",
  "/auth.css",
  "/comunidade.css",
  "/app.js",
  "/auth.js",
  "/comunidade.js",
  "/camera.js",
  "/admin.js",
  "/pwa.js",
  "/manifest.json",
  "/icon-192.png",
  "/icon-512.png"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => cache.addAll(ESTATICOS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);

  // Só GET do próprio site; o resto passa direto.
  if (event.request.method !== "GET" || url.origin !== self.location.origin) return;

  // API e páginas: sempre rede, sem cache.
  if (url.pathname.startsWith("/api/")) return;

  if (event.request.mode === "navigate") {
    event.respondWith(
      fetch(event.request).catch(() => new Response(
        "<!doctype html><html lang=\"pt-BR\"><meta charset=\"utf-8\">" +
        "<meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">" +
        "<title>ELO — sem internet</title>" +
        "<body style=\"font-family:Arial,sans-serif;padding:3rem;color:#142a43;text-align:center\">" +
        "<h1>Você está sem internet</h1>" +
        "<p>O ELO precisa de conexão para carregar a comunidade. " +
        "Verifique sua internet e tente de novo. 🙏</p></body></html>",
        { headers: { "Content-Type": "text/html; charset=utf-8" } }
      ))
    );
    return;
  }

  // CSS/JS: rede primeiro (HTML novo nunca combina com CSS/JS velho,
  // que já causou ícones gigantes); cache só como reserva sem internet.
  if (ESTATICOS.includes(url.pathname) && /\.(css|js)$/.test(url.pathname)) {
    event.respondWith(
      fetch(event.request).then((response) => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put(event.request, copy));
        }
        return response;
      }).catch(() => caches.match(event.request, { ignoreSearch: true }))
    );
    return;
  }

  // Demais estáticos (ícones, manifest): cache primeiro, atualizando por trás.
  if (ESTATICOS.includes(url.pathname)) {
    event.respondWith(
      caches.match(event.request).then((cached) => {
        const network = fetch(event.request).then((response) => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(CACHE).then((cache) => cache.put(event.request, copy));
          }
          return response;
        }).catch(() => cached);
        return cached || network;
      })
    );
  }
});
