(function () {
  const form = document.querySelector("form[data-auth]");
  if (!form) return;

  const mode = form.dataset.auth; // "login" | "register" | "forgot" | "reset" | "resend"
  const alertBox = document.getElementById("form-alert");
  const submitBtn = form.querySelector(".submit");
  const submitLabel = submitBtn.textContent;

  const params = new URLSearchParams(window.location.search);

  // Quem já está logado vai direto para a comunidade.
  if (mode === "login" || mode === "register") {
    fetch("/api/auth/me", { credentials: "same-origin" })
      .then((r) => { if (r.ok) window.location.replace("/comunidade"); })
      .catch(() => {});
  }

  if (mode === "reset" && !/^[a-f0-9]{64}$/.test(params.get("token") || "")) {
    form.hidden = true;
    const box = document.createElement("div");
    box.className = "form-alert show";
    box.textContent = "Este link de redefinição está incompleto. Peça um novo link.";
    form.parentNode.insertBefore(box, form);
  }

  if (mode === "resend" && params.get("token")) {
    const status = document.getElementById("verify-status");
    status.hidden = false;
    status.classList.add("show");
    status.textContent = "Confirmando seu e-mail…";
    fetch("/api/auth/verify-email", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: params.get("token") })
    }).then((r) => r.json().catch(() => ({})).then((body) => ({ ok: r.ok, body })))
      .then(({ ok, body }) => {
        if (ok) {
          status.textContent = "E-mail confirmado! Redirecionando para entrar…";
          setTimeout(() => window.location.assign("/entrar.html"), 1200);
        } else {
          status.textContent = body.error || "Este link é inválido ou expirou. Peça um novo abaixo.";
        }
      }).catch(() => {
        status.textContent = "Sem conexão com o servidor. Tente abrir o link de novo.";
      });
  }

  if (mode === "login" && params.get("reset") === "1") {
    const notice = document.getElementById("reset-notice");
    if (notice) notice.hidden = false;
  }

  // Mostrar/ocultar senha
  document.querySelectorAll("[data-toggle]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const input = document.getElementById(btn.dataset.toggle);
      const show = input.type === "password";
      input.type = show ? "text" : "password";
      btn.textContent = show ? "Ocultar" : "Mostrar";
      btn.setAttribute("aria-label", show ? "Ocultar senha" : "Mostrar senha");
    });
  });

  function clearErrors() {
    alertBox.classList.remove("show");
    alertBox.textContent = "";
    form.querySelectorAll(".field.has-error").forEach((f) => f.classList.remove("has-error"));
    form.querySelectorAll(".field-error").forEach((p) => { p.textContent = ""; });
    form.querySelectorAll("[aria-invalid]").forEach((i) => i.removeAttribute("aria-invalid"));
  }

  function showFieldError(name, message) {
    const p = form.querySelector('[data-error-for="' + name + '"]');
    const input = form.elements[name];
    if (!p || !input) return false;
    p.textContent = message;
    input.closest(".field").classList.add("has-error");
    input.setAttribute("aria-invalid", "true");
    return true;
  }

  function showAlert(message) {
    alertBox.textContent = message;
    alertBox.classList.add("show");
    alertBox.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }

  // Validação rápida no navegador (o servidor valida de novo; esta é só para ajudar a pessoa).
  function validateLocally(data) {
    const errs = {};
    if (mode === "forgot" || mode === "resend") {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(data.email)) errs.email = "Informe um e-mail válido.";
    } else if (mode === "reset") {
      if ((data.password || "").length < 8) errs.password = "A senha precisa ter pelo menos 8 caracteres.";
    } else if (mode === "login") {
      if (!data.identifier) errs.identifier = "Informe seu e-mail ou usuário.";
      if (!data.password) errs.password = "Informe sua senha.";
    } else {
      if (!data.name || data.name.length < 2) errs.name = "Informe seu nome.";
      if (!/^[a-z0-9_]{3,30}$/.test(data.username.replace(/^@/, "").toLowerCase())) errs.username = "Use de 3 a 30 letras minúsculas, números ou _.";
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(data.email)) errs.email = "Informe um e-mail válido.";
      if ((data.password || "").length < 8) errs.password = "A senha precisa ter pelo menos 8 caracteres.";
      if (!data.accept_terms) errs.accept_terms = "Aceite os Termos, a Privacidade e as Diretrizes para continuar.";
      if (!data.confirm_age) errs.confirm_age = "Confirme sua idade para continuar.";
    }
    return errs;
  }

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    clearErrors();

    const data = {};
    new FormData(form).forEach((value, key) => { data[key] = typeof value === "string" ? value.trim() : value; });
    // A senha não deve ter espaços removidos.
    if (form.elements.password) data.password = form.elements.password.value;
    if (form.elements.accept_terms) data.accept_terms = form.elements.accept_terms.checked;
    if (form.elements.confirm_age) data.confirm_age = form.elements.confirm_age.checked;
    if (mode === "reset") data.token = params.get("token") || "";

    const localErrors = validateLocally(data);
    const keys = Object.keys(localErrors);
    if (keys.length) {
      keys.forEach((k) => showFieldError(k, localErrors[k]));
      form.elements[keys[0]].focus();
      return;
    }

    submitBtn.disabled = true;
    submitBtn.textContent = { login: "Entrando…", register: "Criando conta…", forgot: "Enviando…", reset: "Salvando…", resend: "Reenviando…" }[mode];

    try {
      const endpoint = mode === "resend" ? "resend-verification" : mode;
      const res = await fetch("/api/auth/" + endpoint, {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data)
      });
      const body = await res.json().catch(() => ({}));

      if (res.ok) {
        if (mode === "forgot" || mode === "resend") {
          form.hidden = true;
          const sent = document.getElementById("sent");
          sent.textContent = mode === "forgot"
            ? "Se existir uma conta com esse e-mail, enviamos um link para redefinir a senha. Ele vale por 1 hora. Confira também a caixa de spam."
            : "Se existir uma conta ainda não confirmada com esse e-mail, reenviamos o link de confirmação. Ele vale por 24 horas. Confira também a caixa de spam.";
          sent.hidden = false;
        } else if (mode === "register" && body.needs_verification) {
          window.location.assign("/confirmar-email.html");
        } else if (mode === "reset") {
          window.location.assign("/entrar.html?reset=1");
        } else {
          window.location.assign("/comunidade");
        }
        return;
      }

      let focused = false;
      if (body.fields) {
        Object.keys(body.fields).forEach((name) => {
          if (showFieldError(name, body.fields[name]) && !focused) {
            form.elements[name].focus();
            focused = true;
          }
        });
      }
      if (!focused) {
        showAlert(body.error || "Não foi possível continuar. Tente novamente.");
        if (body.code === "email_not_verified") {
          const link = document.createElement("a");
          link.href = "/confirmar-email.html";
          link.textContent = " Reenviar link de confirmação.";
          alertBox.append(link);
        }
      }
    } catch (_e) {
      showAlert("Sem conexão com o servidor. Verifique sua internet e tente de novo.");
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = submitLabel;
    }
  });
})();
