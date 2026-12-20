document.getElementById("year").textContent = new Date().getFullYear();

// Se a pessoa já está logada, troca os botões de entrada por um atalho para a comunidade.
fetch("/api/auth/me", { credentials: "same-origin" })
  .then((res) => (res.ok ? res.json() : null))
  .then((data) => {
    if (!data) return;
    const top = document.getElementById("top-actions");
    if (top) top.innerHTML = '<a class="button button-small" href="/comunidade">Ir para a comunidade</a>';
    const hero = document.getElementById("hero-cta");
    if (hero) { hero.href = "/comunidade"; hero.firstChild.textContent = "Ir para a comunidade "; }
    document.querySelectorAll(".closing-cta a").forEach((a) => { a.href = "/comunidade"; a.textContent = "Ir para a comunidade"; });
  })
  .catch(() => {});
