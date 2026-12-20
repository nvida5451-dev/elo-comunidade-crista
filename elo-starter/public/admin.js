(function () {
  "use strict";
  var root = document.getElementById("list");
  var REASONS = { spam: "Spam", ofensivo: "Ofensivo", assedio: "Assédio", inapropriado: "Inapropriado", outro: "Outro" };

  function h(tag, attrs) {
    var el = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      var v = attrs[k];
      if (v === null || v === undefined || v === false) return;
      if (k === "class") el.className = v;
      else if (k.slice(0, 2) === "on") el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v);
    });
    for (var i = 2; i < arguments.length; i++) if (arguments[i] != null) el.append(arguments[i].nodeType ? arguments[i] : document.createTextNode(String(arguments[i])));
    return el;
  }

  function act(id, action, card, days) {
    fetch("/api/admin/reports/" + id, {
      method: "POST", credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: action, days: days })
    }).then(function (r) {
      if (!r.ok) return r.json().catch(function () { return {}; }).then(function (b) {
        throw new Error(b.error || "Não foi possível concluir.");
      });
      card.remove(); if (!root.querySelector(".card")) empty();
    }).catch(function (e) { window.alert(e.message || "Não foi possível concluir. Atualize a página."); });
  }

  function unsuspend(userId, card) {
    fetch("/api/admin/users/" + userId + "/unsuspend", {
      method: "POST", credentials: "same-origin",
      headers: { "Content-Type": "application/json" }, body: "{}"
    }).then(function (r) {
      if (!r.ok) throw new Error();
      card.remove(); if (!root.querySelector(".card")) empty();
    }).catch(function () { window.alert("Não foi possível reativar. Atualize a página."); });
  }

  var TYPE_LABELS = {
    post: "Publicação", comment: "Comentário", user: "Perfil",
    group: "Grupo", message: "Mensagem privada"
  };

  function empty() { root.append(h("p", { class: "empty" }, "Nenhuma denúncia aberta. Tudo em paz por aqui. 🙏")); }

  fetch("/api/admin/reports", { credentials: "same-origin" }).then(function (r) {
    if (!r.ok) { window.location.replace("/comunidade"); throw new Error(); }
    return r.json();
  }).then(function (d) {
    if (!d.reports.length) return empty();
    d.reports.forEach(function (r) {
      var card = h("article", { class: "card" },
        h("p", { class: "muted", style: "margin:0 0 8px;font-size:13px" },
          TYPE_LABELS[r.type] + (r.group_name ? " “" + r.group_name + "”" : "")
          + " de @" + r.content_author + " · denunciado por @" + r.reporter + " · " + REASONS[r.reason]
          + (r.author_suspended ? " · conta já suspensa" : "")),
        h("p", { class: "post-body", style: "margin:0 0 10px" }, r.content || "(sem texto)"),
        r.details ? h("p", { class: "muted", style: "margin:0 0 12px;font-size:14px" }, "Observação: " + r.details) : null,
        h("div", { class: "profile-actions", style: "margin-top:0" },
          r.type !== "user"
            ? h("button", { class: "btn danger", type: "button", onclick: function () {
                if (r.type === "group" && !window.confirm("Apagar este grupo e todas as publicações dele?")) return;
                act(r.id, "hide", card);
              } }, r.type === "group" ? "Apagar grupo" : "Esconder conteúdo")
            : null,
          !r.author_is_admin && !r.author_suspended
            ? h("button", { class: "btn danger", type: "button", onclick: function () {
                if (!window.confirm("Suspender @" + r.content_author + " por 30 dias? A conta perde o acesso e o conteúdo denunciado é escondido.")) return;
                act(r.id, "suspend", card, 30);
              } }, "Suspender 30 dias")
            : null,
          r.author_suspended
            ? h("button", { class: "btn ghost", type: "button", onclick: function () { unsuspend(r.content_author_id, card); } }, "Reativar conta")
            : null,
          h("button", { class: "btn ghost", type: "button", onclick: function () { act(r.id, "dismiss", card); } }, "Ignorar denúncia")));
      root.append(card);
    });
  }).catch(function () {});
})();
