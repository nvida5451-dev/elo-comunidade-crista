(function () {
  "use strict";

  var mount = document.getElementById("view");
  var view = mount; // a cada troca de tela, vira um contêiner novo (telas antigas não aparecem por cima)
  var me = null;

  var REASONS = {
    spam: "Spam ou propaganda",
    ofensivo: "Conteúdo ofensivo",
    assedio: "Assédio ou perseguição",
    inapropriado: "Conteúdo inapropriado",
    outro: "Outro motivo"
  };
  var UFS = "AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO".split(" ");

  var CATEGORIES = {
    reflexao: "💭 Reflexão",
    pergunta: "❓ Pergunta bíblica",
    testemunho: "✨ Testemunho",
    oracao: "🙏 Pedido de oração",
    ajuda: "🤝 Pedido de ajuda"
  };

  // [id, nome, capítulos, testamento]
  var BOOKS = [
    ["GEN","Gênesis",50,"AT"],["EXO","Êxodo",40,"AT"],["LEV","Levítico",27,"AT"],["NUM","Números",36,"AT"],
    ["DEU","Deuteronômio",34,"AT"],["JOS","Josué",24,"AT"],["JDG","Juízes",21,"AT"],["RUT","Rute",4,"AT"],
    ["1SA","1 Samuel",31,"AT"],["2SA","2 Samuel",24,"AT"],["1KI","1 Reis",22,"AT"],["2KI","2 Reis",25,"AT"],
    ["1CH","1 Crônicas",29,"AT"],["2CH","2 Crônicas",36,"AT"],["EZR","Esdras",10,"AT"],["NEH","Neemias",13,"AT"],
    ["EST","Ester",10,"AT"],["JOB","Jó",42,"AT"],["PSA","Salmos",150,"AT"],["PRO","Provérbios",31,"AT"],
    ["ECC","Eclesiastes",12,"AT"],["SNG","Cantares",8,"AT"],["ISA","Isaías",66,"AT"],["JER","Jeremias",52,"AT"],
    ["LAM","Lamentações",5,"AT"],["EZK","Ezequiel",48,"AT"],["DAN","Daniel",12,"AT"],["HOS","Oseias",14,"AT"],
    ["JOL","Joel",3,"AT"],["AMO","Amós",9,"AT"],["OBA","Obadias",1,"AT"],["JON","Jonas",4,"AT"],
    ["MIC","Miqueias",7,"AT"],["NAM","Naum",3,"AT"],["HAB","Habacuque",3,"AT"],["ZEP","Sofonias",3,"AT"],
    ["HAG","Ageu",2,"AT"],["ZEC","Zacarias",14,"AT"],["MAL","Malaquias",4,"AT"],
    ["MAT","Mateus",28,"NT"],["MRK","Marcos",16,"NT"],["LUK","Lucas",24,"NT"],["JHN","João",21,"NT"],
    ["ACT","Atos",28,"NT"],["ROM","Romanos",16,"NT"],["1CO","1 Coríntios",16,"NT"],["2CO","2 Coríntios",13,"NT"],
    ["GAL","Gálatas",6,"NT"],["EPH","Efésios",6,"NT"],["PHP","Filipenses",4,"NT"],["COL","Colossenses",4,"NT"],
    ["1TH","1 Tessalonicenses",5,"NT"],["2TH","2 Tessalonicenses",3,"NT"],["1TI","1 Timóteo",6,"NT"],
    ["2TI","2 Timóteo",4,"NT"],["TIT","Tito",3,"NT"],["PHM","Filemom",1,"NT"],["HEB","Hebreus",13,"NT"],
    ["JAS","Tiago",5,"NT"],["1PE","1 Pedro",5,"NT"],["2PE","2 Pedro",3,"NT"],["1JN","1 João",5,"NT"],
    ["2JN","2 João",1,"NT"],["3JN","3 João",1,"NT"],["JUD","Judas",1,"NT"],["REV","Apocalipse",22,"NT"]
  ];
  function bookName(id) {
    for (var i = 0; i < BOOKS.length; i++) if (BOOKS[i][0] === id) return BOOKS[i][1];
    return id;
  }

  // Versículo do dia: um para cada dia do ano (gira pela lista).
  var DAILY_VERSES = [
    ["PSA",23,1],["JHN",3,16],["PHP",4,13],["ISA",41,10],["JER",29,11],
    ["PRO",3,5],["ROM",8,28],["PSA",46,1],["MAT",11,28],["JOS",1,9],
    ["HEB",11,1],["GAL",5,22],["PSA",121,1],["1CO",13,4],["LAM",3,22],
    ["ROM",15,13],["JHN",14,27],["PSA",27,1],["ISA",40,31],["MAT",6,33],
    ["PHP",4,6],["COL",3,23],["PSA",37,5],["2TI",1,7],["JAS",1,5],
    ["1PE",5,7],["PSA",19,14],["ROM",12,2],["EPH",2,8],["PSA",90,12]
  ];

  var TRANSLATIONS = {
    arc1911: "Almeida Revista e Corrigida (1911)",
    blivre: "Bíblia Livre (2018)",
    onbv: "Open Nova Bíblia Viva (2007)"
  };

  // ---------- utilidades ----------

  // Cria elementos sempre com textContent (nunca innerHTML): conteúdo de usuários não vira HTML.
  function h(tag, attrs) {
    var el = document.createElement(tag);
    var a = attrs || {};
    Object.keys(a).forEach(function (k) {
      var v = a[k];
      if (v === null || v === undefined || v === false) return;
      if (k === "class") el.className = v;
      else if (k.slice(0, 2) === "on") el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? "" : v);
    });
    for (var i = 2; i < arguments.length; i++) append(el, arguments[i]);
    return el;
  }
  function append(el, kid) {
    if (kid === null || kid === undefined || kid === false) return;
    if (Array.isArray(kid)) { kid.forEach(function (k) { append(el, k); }); return; }
    el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  }

  function api(path, opts) {
    opts = opts || {};
    return fetch("/api" + path, {
      method: opts.method || "GET",
      credentials: "same-origin",
      headers: opts.body ? { "Content-Type": "application/json" } : undefined,
      body: opts.body ? JSON.stringify(opts.body) : undefined
    }).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (data) {
        if (res.status === 401 && !(opts.allow401)) { window.location.replace("/entrar.html"); throw new Error("Sessão expirada."); }
        if (!res.ok) { var e = new Error(data.error || "Algo deu errado. Tente de novo."); e.fields = data.fields; e.status = res.status; throw e; }
        return data;
      });
    });
  }

  function timeAgo(iso) {
    var s = (Date.now() - new Date(iso).getTime()) / 1000;
    if (s < 60) return "agora";
    if (s < 3600) return "há " + Math.floor(s / 60) + " min";
    if (s < 86400) return "há " + Math.floor(s / 3600) + " h";
    if (s < 7 * 86400) return "há " + Math.floor(s / 86400) + " d";
    return new Date(iso).toLocaleDateString("pt-BR");
  }

  var avatarVersion = 0;
  var coverVersion = 0; // muda ao trocar/remover a própria foto (fura o cache)
  function avatar(name, username, cls, hasAvatar) {
    name = name || "?";
    var idx = (name.charCodeAt(0) + name.length) % 5;
    var el = h("span", { class: "avatar av" + idx + (cls ? " " + cls : ""), "aria-hidden": "true" },
      name.trim().charAt(0).toUpperCase());
    if (username && hasAvatar) {
      var src = "/api/users/" + encodeURIComponent(username) + "/avatar";
      if (me && username === me.username && avatarVersion) src += "?v=" + avatarVersion;
      var img = h("img", { src: src, alt: "" });
      img.addEventListener("error", function () { img.remove(); });
      el.append(img);
    }
    return el;
  }

  var toastTimer;
  function toast(msg) {
    var old = document.querySelector(".toast");
    if (old) old.remove();
    var t = h("div", { class: "toast", role: "status" }, msg);
    document.body.append(t);
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.remove(); }, 2600);
  }

  function setBadge(id, n) {
    var el = document.getElementById(id);
    if (!el) return;
    el.hidden = !n;
    el.textContent = n > 99 ? "99+" : String(n || "");
  }
  function refreshBadges() {
    return api("/notifications", { allow401: true }).then(function (d) {
      setBadge("notif-badge", d.unread);
      setBadge("msg-badge", d.unread_messages);
    }).catch(function () {});
  }

  function modal(title, build) {
    var dlg = h("dialog", { class: "modal" });
    function close() { if (dlg.open) dlg.close(); dlg.remove(); }
    dlg.append(h("h2", {}, title), build(close));
    dlg.addEventListener("cancel", function () { setTimeout(function () { dlg.remove(); }); });
    document.body.append(dlg);
    dlg.showModal();
    return close;
  }

  // Câmera dentro do ELO (v0.5.3): em todo lugar de upload, dois
  // botões — tirar foto/gravar vídeo aqui dentro ou escolher da
  // galeria. O arquivo capturado entra no mesmo fluxo de publicação.
  function mediaPickRow(items) {
    return h("div", { class: "media-pick" }, items.map(function (it) {
      return h("button", { class: "btn" + (it.ghost ? " ghost" : ""), type: "button",
        onclick: it.onclick }, it.label);
    }));
  }
  function openCamera(kind, opts, onFile, galleryInput) {
    opts = opts || {};
    if (window.EloCamera) {
      window.EloCamera.open({
        kind: kind,
        maxSeconds: opts.maxSeconds || 60,
        facing: opts.facing,
        title: opts.title,
        onFile: onFile,
        onGallery: function () { galleryInput.click(); }
      });
    } else {
      galleryInput.click();
    }
  }

  function place(u) {
    var parts = [];
    if (u.city) parts.push(u.city + (u.state ? "/" + u.state : ""));
    else if (u.state) parts.push(u.state);
    if (u.church_name) parts.push(u.church_name);
    return parts.join(" · ");
  }

  // ---------- publicações ----------

  function reportDialog(type, id) {
    modal("Denunciar", function (close) {
      var sel = h("select", { id: "rep-reason" }, Object.keys(REASONS).map(function (k) { return h("option", { value: k }, REASONS[k]); }));
      var det = h("textarea", { id: "rep-det", rows: "3", maxlength: "500", placeholder: "Quer contar mais? (opcional)" });
      var err = h("p", { class: "error-text", hidden: true });
      var send = h("button", { class: "btn", type: "button" }, "Enviar denúncia");
      send.addEventListener("click", function () {
        send.disabled = true;
        api("/reports", { method: "POST", body: { type: type, id: id, reason: sel.value, details: det.value } })
          .then(function () { close(); toast("Denúncia enviada. Obrigado por cuidar da comunidade."); })
          .catch(function (e) { err.textContent = e.message; err.hidden = false; send.disabled = false; });
      });
      return h("div", {},
        h("label", { for: "rep-reason" }, "Motivo"), sel,
        h("label", { for: "rep-det" }, "Detalhes"), det, err,
        h("div", { class: "modal-actions" }, h("button", { class: "btn ghost", type: "button", onclick: close }, "Cancelar"), send));
    });
  }

  // Comentários com resposta (texto, foto e vídeo usam a mesma caixa).
  function genericComments(kind, id, countEl) {
    var list = h("div", {});
    var box = h("div", { class: "comments" }, list);
    var input = h("input", { type: "text", maxlength: "2000", placeholder: "Escreva um comentário…", "aria-label": "Comentário" });
    var send = h("button", { class: "btn", type: "button" }, "Enviar");
    var err = h("p", { class: "error-text", hidden: true });
    var replyBar = h("div", { class: "reply-bar", hidden: true });
    var replyTo = null;
    var count = Number(countEl.textContent) || 0;
    var base = kind === "post" ? "/posts/" + id : kind === "photo" ? "/photos/" + id : "/reels/" + id;
    var delBase = kind === "post" ? "/comments/" : kind === "photo" ? "/photos/comments/" : "/reels/comments/";

    function setReply(c) {
      replyTo = c;
      replyBar.replaceChildren(
        h("span", {}, "Respondendo a " + c.author_name + " "),
        h("button", { type: "button", class: "link-btn", onclick: function () { setReply(null); } }, "cancelar"));
      replyBar.hidden = !c;
      input.placeholder = c ? "Escreva sua resposta…" : "Escreva um comentário…";
      if (c) input.focus();
    }

    function item(c, children) {
      var el = h("div", { class: "comment" + (c.parent_id ? " reply" : "") });
      var tools = h("div", { class: "comment-tools" }, h("span", {}, timeAgo(c.created_at)));
      tools.append(h("button", { type: "button", onclick: function () { setReply(c); } }, "Responder"));
      if (c.can_delete) {
        tools.append(h("button", { type: "button", onclick: function () {
          if (!window.confirm("Apagar este comentário? As respostas dele também somem.")) return;
          api(delBase + c.id, { method: "DELETE" }).then(function () { load(); })
            .catch(function (e) { toast(e.message); });
        } }, "Apagar"));
      }
      if (kind === "post") {
        tools.append(h("button", { type: "button", onclick: function () { reportDialog("comment", c.id); } }, "Denunciar"));
      }
      el.append(avatar(c.author_name, c.author_username, "avatar-sm", c.author_has_avatar),
        h("div", { class: "comment-bubble" },
          h("a", { class: "who", href: "#/u/" + c.author_username }, c.author_name),
          h("p", {}, c.body), tools));
      var wrap = h("div", {}, el);
      (children || []).forEach(function (kid) { wrap.append(kid); });
      return wrap;
    }

    function load() {
      return api(base + "/comments").then(function (d) {
        list.replaceChildren();
        count = d.comments.length;
        countEl.textContent = count;
        if (!d.comments.length) list.append(h("p", { class: "muted", style: "font-size:14px" }, "Nenhum comentário ainda. Seja a primeira pessoa a comentar. 🙏"));
        var byId = {};
        d.comments.forEach(function (c) { byId[c.id] = { c: c, kids: [] }; });
        var roots = [];
        d.comments.forEach(function (c) {
          if (c.parent_id && byId[c.parent_id]) byId[c.parent_id].kids.push(byId[c.id]);
          else roots.push(byId[c.id]);
        });
        function render(node) { return item(node.c, node.kids.map(render)); }
        roots.forEach(function (n) { list.append(render(n)); });
      }).catch(function (e) { list.replaceChildren(h("p", { class: "error-text" }, e.message)); });
    }
    load();

    function submit() {
      var body = input.value.trim();
      if (!body) { input.focus(); return; }
      send.disabled = true; err.hidden = true;
      api(base + "/comments", { method: "POST", body: { body: body, parent_id: replyTo ? replyTo.id : null } })
        .then(function () { input.value = ""; setReply(null); return load(); })
        .catch(function (e) { err.textContent = e.message; err.hidden = false; })
        .then(function () { send.disabled = false; });
    }
    send.addEventListener("click", submit);
    input.addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); submit(); } });
    box.append(replyBar, h("div", { class: "comment-form" }, input, send), err);
    return box;
  }

  function commentsBox(post, countEl) { return genericComments("post", post.id, countEl); }

  // ---------- ações comuns: salvar, compartilhar, editar, excluir, denunciar ----------

  function reportItemDialog(kind, id, onRemoved) {
    var label = kind === "post" ? "publicação" : kind === "photo" ? "foto" : "vídeo";
    modal("Denunciar " + label, function (close) {
      var sel = h("select", {}, Object.keys(REASONS).map(function (k) { return h("option", { value: k }, REASONS[k]); }));
      var det = h("textarea", { rows: "3", maxlength: "500", placeholder: "Quer contar mais? (opcional)" });
      var err = h("p", { class: "error-text", hidden: true });
      var send = h("button", { class: "btn", type: "button" }, "Enviar denúncia");
      send.addEventListener("click", function () {
        send.disabled = true;
        var path = kind === "post" ? "/posts/" + id + "/report"
          : kind === "photo" ? "/photos/" + id + "/report" : "/reels/" + id + "/report";
        api(path, { method: "POST", body: { reason: sel.value, details: det.value } })
          .then(function (d) {
            close();
            toast(d.removed
              ? "Denúncia enviada. O post saiu do feed e foi para a moderação."
              : "Denúncia enviada. Obrigado por avisar a moderação.");
            if (onRemoved && d.removed) onRemoved();
          })
          .catch(function (e) { err.textContent = e.message; err.hidden = false; send.disabled = false; });
      });
      return h("div", {},
        h("label", {}, "Motivo"), sel,
        h("label", {}, "Detalhes"), det, err,
        h("div", { class: "modal-actions" },
          h("button", { class: "btn ghost", type: "button", onclick: close }, "Cancelar"), send));
    });
  }

  function shareDialog(kind, item) {
    var link = window.location.origin + "/comunidade" +
      (kind === "post" ? "#/post/" + item.id : kind === "photo" ? "#/fotos" : "#/reels");
    modal("Compartilhar", function (close) {
      var repost = h("button", { class: "btn", type: "button" },
        item.shared ? "Desfazer compartilhamento" : "↗ Compartilhar no feed");
      repost.addEventListener("click", function () {
        repost.disabled = true;
        api("/items/" + kind + "/" + item.id + "/share", { method: "POST", body: {} })
          .then(function (d) {
            item.shared = d.shared; item.share_count = d.share_count;
            close();
            toast(d.shared ? "Compartilhado no feed! ↗" : "Compartilhamento desfeito.");
            route();
          }).catch(function (e) { toast(e.message); repost.disabled = false; });
      });
      var copy = h("button", { class: "btn ghost", type: "button" }, "🔗 Copiar link");
      copy.addEventListener("click", function () {
        function done() { toast("Link copiado! 🔗"); close(); }
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(link).then(done).catch(function () { toast(link); });
        } else toast(link);
      });
      var parts = [h("p", { class: "muted", style: "margin:0 0 12px" },
        "Compartilhar no feed mostra este post para quem segue você, com o nome de quem postou. ",
        "Também dá para copiar o link ou mandar pelo celular.")];
      var actions = h("div", { class: "profile-actions" }, repost, copy);
      if (navigator.share) {
        var native = h("button", { class: "btn ghost", type: "button" }, "📲 Compartilhar no celular");
        native.addEventListener("click", function () {
          navigator.share({ title: "ELO", text: "Veja no ELO 🙏", url: link }).catch(function () {});
        });
        actions.append(native);
      }
      parts.push(actions,
        h("div", { class: "modal-actions" },
          h("button", { class: "btn ghost", type: "button", onclick: close }, "Fechar")));
      return h("div", {}, parts);
    });
  }

  function saveShareButtons(kind, item) {
    var saveBtn = h("button", { class: "act push" + (item.saved ? " on" : ""), type: "button",
      "aria-label": item.saved ? "Remover dos salvos" : "Salvar post",
      title: item.saved ? "Salvo" : "Salvar" }, "🔖");
    saveBtn.addEventListener("click", function () {
      saveBtn.disabled = true;
      api("/items/" + kind + "/" + item.id + "/save", { method: "POST", body: {} })
        .then(function (d) {
          item.saved = d.saved;
          saveBtn.setAttribute("aria-label", d.saved ? "Remover dos salvos" : "Salvar post");
          saveBtn.title = d.saved ? "Salvo" : "Salvar";
          saveBtn.classList.toggle("on", d.saved);
          toast(d.saved ? "Post salvo. Veja em Minha conta → Salvos. 🔖" : "Post removido dos salvos.");
        }).catch(function (e) { toast(e.message); })
        .then(function () { saveBtn.disabled = false; });
    });
    var shareBtn = h("button", { class: "act", type: "button",
      "aria-label": "Compartilhar", title: "Compartilhar" },
      "↗" + (item.share_count ? " " + item.share_count : ""));
    shareBtn.addEventListener("click", function () { shareDialog(kind, item); });
    return [shareBtn, saveBtn];
  }

  function editItemDialog(kind, item, onDone) {
    modal(kind === "post" ? "Editar publicação" : "Editar legenda", function (close) {
      var text = h("textarea", { rows: kind === "post" ? "5" : "3",
        maxlength: kind === "post" ? "5000" : kind === "photo" ? "500" : "280" });
      text.value = kind === "post" ? item.body : (item.caption || "");
      var err = h("p", { class: "error-text", hidden: true });
      var send = h("button", { class: "btn", type: "button" }, "Salvar");
      send.addEventListener("click", function () {
        send.disabled = true; err.hidden = true;
        var path = kind === "post" ? "/posts/" + item.id
          : kind === "photo" ? "/photos/" + item.id : "/reels/" + item.id;
        var body = kind === "post"
          ? { body: text.value, category: item.category, bible_reference: item.bible_reference || null }
          : { caption: text.value, category: item.category };
        api(path, { method: "PATCH", body: body }).then(function () {
          close(); toast("Post atualizado. ✏️"); if (onDone) onDone();
        }).catch(function (e) { err.textContent = e.message; err.hidden = false; send.disabled = false; });
      });
      return h("div", {},
        h("label", {}, kind === "post" ? "Texto" : "Legenda"), text, err,
        h("div", { class: "modal-actions" },
          h("button", { class: "btn ghost", type: "button", onclick: close }, "Cancelar"), send));
    });
  }

  function deleteItem(kind, item, card, btn) {
    if (item._deleting) return; // toque duplo não dispara duas exclusões
    if (!window.confirm("Excluir este post de vez? Ele some do feed, do perfil e da aba dele, " +
      "junto com comentários e curtidas. Não dá para desfazer.")) return;
    item._deleting = true;
    if (btn) btn.disabled = true;
    var path = kind === "post" ? "/posts/" + item.id
      : kind === "photo" ? "/photos/" + item.id : "/reels/" + item.id;
    api(path, { method: "DELETE" }).then(function () {
      toast("Post excluído.");
      if (card) card.remove(); else route();
    }).catch(function (e) {
      item._deleting = false;
      if (btn) btn.disabled = false;
      if (e.status === 404) {
        // Lista desatualizada (post já excluído ou deploy trocando):
        // avisa com clareza e recarrega a tela em vez de deixar o
        // post fantasma na tela.
        toast("Esse post já não existe mais. Atualizei a lista para você.");
        route();
      } else {
        toast(e.message || "Não foi possível excluir agora. Tente de novo.");
      }
    });
  }

  // Menu de três pontinhos (⋯) no canto do post, estilo Instagram:
  // Editar/Excluir só no próprio post (admin também exclui o dos
  // outros) e Denunciar só no post dos outros. Assim a fileira de
  // ações embaixo cabe na largura do celular.
  var openMenu = null;
  function closePostMenu() {
    if (openMenu) { openMenu.hidden = true; openMenu = null; }
  }
  document.addEventListener("click", closePostMenu);
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape") closePostMenu();
  });

  function postMenu(kind, item, card, opts) {
    opts = opts || {};
    var items = [];
    (opts.extra || []).forEach(function (x) { items.push(x); });
    if (opts.isAuthor) {
      items.push({ label: "✏️ Editar", run: function () {
        editItemDialog(kind, item, function () { route(); });
      } });
    }
    if (opts.isAuthor || opts.canDelete) {
      items.push({ label: "🗑️ Excluir", danger: true, run: function () {
        deleteItem(kind, item, card);
      } });
    }
    if (!opts.isAuthor) {
      items.push({ label: "🚩 Denunciar", run: function () {
        if (opts.onReport) opts.onReport();
        else reportItemDialog(kind, item.id, function () { if (card) card.remove(); });
      } });
    }
    if (!items.length) return null;
    var menu = h("div", { class: "post-menu", role: "menu", hidden: true });
    items.forEach(function (x) {
      var b = h("button", { type: "button", role: "menuitem",
        class: "post-menu-item" + (x.danger ? " danger" : "") }, x.label);
      b.addEventListener("click", function (e) {
        e.stopPropagation();
        closePostMenu();
        x.run();
      });
      menu.append(b);
    });
    var btn = h("button", { class: "menu-dots", type: "button",
      "aria-label": "Mais opções do post", "aria-haspopup": "menu",
      "aria-expanded": "false", title: "Mais opções" }, "⋯");
    btn.addEventListener("click", function (e) {
      e.stopPropagation();
      var wasOpen = openMenu === menu && !menu.hidden;
      closePostMenu();
      if (wasOpen) { btn.setAttribute("aria-expanded", "false"); return; }
      menu.hidden = false;
      openMenu = menu;
      btn.setAttribute("aria-expanded", "true");
      // Se o post está perto do fim da tela, o menu abre para cima
      // para não ficar atrás da barra de baixo.
      var rect = btn.getBoundingClientRect();
      var menuH = menu.offsetHeight || 160;
      menu.classList.toggle("up", rect.bottom + menuH > window.innerHeight - 76);
    });
    return h("div", { class: "post-menu-wrap" + (opts.overlay ? " overlay" : "") }, btn, menu);
  }

  function statusBanner(item) {
    if (item.status === "pending") {
      return h("p", { class: "status-banner" },
        item.pending_reason === "reports"
          ? "⚠️ Em revisão por denúncias — fora do feed até a moderação decidir."
          : "⏳ Pendente de aprovação — só você vê por enquanto. Depois de 3 posts aprovados, sua conta publica direto.");
    }
    if (item.status === "rejected") {
      return h("p", { class: "status-banner rejected" },
        "❌ Recusado pela moderação." +
        (item.rejection_reason ? " Motivo: " + item.rejection_reason : ""));
    }
    return null;
  }

  // ---------- visualizações (views) ----------
  // Conta quando o post fica visível na tela (pelo menos metade dele
  // por ~0,6s) — pré-carga que ninguém viu não conta. Manda em lote
  // para não travar a rolagem. Pessoa única e autor não contam: o
  // servidor garante; aqui só evitamos repetir o mesmo post na sessão.
  var viewQueue = [];
  var viewTimer = null;
  var viewSeen = {};
  function flushViews() {
    viewTimer = null;
    if (!viewQueue.length) return;
    var items = viewQueue.splice(0, viewQueue.length);
    fetch("/api/items/views", {
      method: "POST", credentials: "same-origin", keepalive: true,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ items: items })
    }).catch(function () {});
  }
  function queueView(kind, id) {
    var key = kind + ":" + id;
    if (viewSeen[key]) return;
    viewSeen[key] = true;
    viewQueue.push({ kind: kind, id: id });
    if (!viewTimer) viewTimer = setTimeout(flushViews, 800);
  }
  var viewObserver = ("IntersectionObserver" in window)
    ? new IntersectionObserver(function (entries) {
        entries.forEach(function (entry) {
          var el = entry.target;
          if (entry.isIntersecting && entry.intersectionRatio >= 0.5) {
            if (!el._viewTimer) {
              el._viewTimer = setTimeout(function () {
                el._viewTimer = null;
                queueView(el._viewKind, el._viewId);
                viewObserver.unobserve(el);
              }, 600);
            }
          } else if (el._viewTimer) {
            clearTimeout(el._viewTimer);
            el._viewTimer = null;
          }
        });
      }, { threshold: [0.5] })
    : null;
  function observeView(card, kind, item, isAuthor) {
    if (!card || !item || isAuthor) return;
    if (viewSeen[kind + ":" + item.id]) return;
    if (!viewObserver) { queueView(kind, item.id); return; }
    card._viewKind = kind;
    card._viewId = item.id;
    viewObserver.observe(card);
  }
  // Olhinho com o número: a API só manda "views" para o autor e o
  // admin, então os outros usuários nunca veem a contagem.
  function viewsBadge(item) {
    if (!item || item.views === undefined || item.views === null) return null;
    return h("span", { class: "views-badge",
      title: "Visualizações (pessoas únicas) — só você e a moderação veem" },
      "👁 " + item.views);
  }

  function postCard(p) {
    var card = h("article", { class: "card post" });

    var sub = h("span", { class: "post-sub" }, "@" + p.author_username + " · " + timeAgo(p.created_at),
      viewsBadge(p),
      p.group_id ? h("a", { class: "tag", href: "#/grupo/" + p.group_id }, p.group_name) : null);
    var extraItems = [];
    if (p.is_author && p.category === "oracao") {
      extraItems.push({ label: p.prayer_answered ? "Desmarcar pedido respondido" : "🙌 Pedido respondido",
        run: function () {
          api("/posts/" + p.id + "/answered", { method: "POST" }).then(function (d) {
            p.prayer_answered = d.prayer_answered;
            toast(d.prayer_answered ? "Glória a Deus! Quem orou com você foi avisado. 🙌" : "Pedido reaberto.");
            card.replaceWith(postCard(p));
          }).catch(function (e) { toast(e.message); });
        } });
    }
    card.append(h("div", { class: "post-head" },
      avatar(p.author_name, p.author_username, null, p.author_has_avatar),
      h("div", { class: "post-meta" }, h("a", { class: "post-author", href: "#/u/" + p.author_username }, p.author_name), sub),
      postMenu("post", p, card, { isAuthor: p.is_author, canDelete: p.can_delete, extra: extraItems })));
    var tags = h("div", { class: "post-tags" },
      h("span", { class: "tag cat" }, CATEGORIES[p.category] || CATEGORIES.reflexao),
      p.bible_reference ? h("span", { class: "tag" }, "📖 " + p.bible_reference) : null,
      p.prayer_answered ? h("span", { class: "tag answered" }, "🙌 Pedido respondido") : null);
    card.append(tags);
    var banner = statusBanner(p);
    if (banner) card.append(banner);
    card.append(h("p", { class: "post-body" }, p.body));

    var amenCount = h("b", {}, p.amen_count);
    var amenLabel = p.category === "oracao" ? "🙏 Estou orando " : "🙏 Amém ";
    var amenBtn = h("button", { class: "act" + (p.amened ? " on" : ""), type: "button", "aria-pressed": p.amened ? "true" : "false" }, amenLabel, amenCount);
    amenBtn.addEventListener("click", function () {
      amenBtn.disabled = true;
      api("/posts/" + p.id + "/amen", { method: "POST" }).then(function (d) {
        amenCount.textContent = d.count;
        amenBtn.classList.toggle("on", d.amened);
        amenBtn.setAttribute("aria-pressed", d.amened ? "true" : "false");
      }).catch(function (e) { toast(e.message); }).then(function () { amenBtn.disabled = false; });
    });

    var commentCount = h("b", {}, p.comment_count);
    var commentsEl = null;
    var commentBtn = h("button", { class: "act", type: "button", "aria-expanded": "false",
      "aria-label": "Comentar", title: "Comentar" }, "💬 ", commentCount);
    commentBtn.addEventListener("click", function () {
      if (commentsEl) {
        commentsEl.remove(); commentsEl = null; commentBtn.setAttribute("aria-expanded", "false"); return;
      }
      commentsEl = commentsBox(p, commentCount);
      card.append(commentsEl);
      commentBtn.setAttribute("aria-expanded", "true");
      var inp = commentsEl.querySelector("input"); if (inp) inp.focus();
    });

    var actions = h("div", { class: "post-actions" }, amenBtn, commentBtn);
    saveShareButtons("post", p).forEach(function (b) { actions.append(b); });
    card.append(actions);
    observeView(card, "post", p, p.is_author);
    return card;
  }

  function feedList(query, emptyText) {
    var wrap = h("div", {});
    var list = h("div", {});
    var more = h("button", { class: "link-btn more", type: "button", hidden: true }, "Ver mais");
    var cursor = null;

    function load() {
      more.disabled = true;
      var qs = new URLSearchParams(query);
      if (cursor) qs.set("before", cursor);
      return api("/posts?" + qs.toString()).then(function (d) {
        var empty = list.querySelector(".empty"); if (empty) empty.remove();
        d.posts.forEach(function (p) { list.append(postCard(p)); });
        if (d.posts.length) cursor = d.posts[d.posts.length - 1].id;
        more.hidden = !d.has_more;
        if (!list.children.length) list.append(h("p", { class: "empty" }, emptyText));
      }).catch(function (e) { list.append(h("p", { class: "error-text" }, e.message)); })
        .then(function () { more.disabled = false; });
    }
    more.addEventListener("click", load);
    wrap.append(list, more);
    load();
    return {
      el: wrap,
      prepend: function (p) {
        var empty = list.querySelector(".empty"); if (empty) empty.remove();
        list.prepend(postCard(p));
      }
    };
  }

  function composer(opts) {
    var ta = h("textarea", { rows: "3", maxlength: "5000", placeholder: opts.placeholder || "Compartilhe uma reflexão, testemunho ou pergunta…", "aria-label": "Escrever publicação" });
    var catSel = h("select", { "aria-label": "Categoria da publicação" },
      Object.keys(CATEGORIES).map(function (k) { return h("option", { value: k }, CATEGORIES[k]); }));
    catSel.value = opts.category || "reflexao";
    var refInput = h("input", { type: "text", maxlength: "80", placeholder: "Referência bíblica (opcional), ex.: Romanos 8:28", "aria-label": "Referência bíblica" });
    if (opts.bibleReference) refInput.value = opts.bibleReference;
    var sel = null;
    if (opts.groups && opts.groups.length) {
      sel = h("select", { "aria-label": "Onde publicar" },
        h("option", { value: "" }, "Para toda a comunidade"),
        opts.groups.map(function (g) { return h("option", { value: g.id }, g.name); }));
    }
    var err = h("p", { class: "error-text", hidden: true });
    var btn = h("button", { class: "submit small", type: "button" }, "Publicar");
    btn.addEventListener("click", function () {
      var body = ta.value.trim();
      if (!body) { ta.focus(); return; }
      btn.disabled = true; err.hidden = true;
      api("/posts", { method: "POST", body: {
          body: body,
          group_id: opts.groupId || (sel && sel.value) || null,
          category: catSel.value,
          bible_reference: refInput.value.trim() || null
        } })
        .then(function (d) {
          ta.value = ""; if (!opts.bibleReference) refInput.value = "";
          if (d.post && d.post.status === "pending") {
            toast("Publicação enviada! Ela aparece para todos depois da aprovação da moderação. 🙏");
          } else if (d.post && d.post.status === "approved") {
            toast("Publicado! 🙏");
          }
          opts.onPosted(d.post);
        })
        .catch(function (e) { err.textContent = e.message; err.hidden = false; })
        .then(function () { btn.disabled = false; });
    });
    return h("div", { class: "card composer" },
      h("div", { class: "composer-row" }, avatar(me.name, me.username, null, me.has_avatar), ta),
      h("div", { class: "composer-meta" }, catSel, refInput),
      h("div", { class: "composer-foot" }, sel || h("span"), btn), err);
  }

  // ---------- telas ----------

  // ---------- cartões de foto/vídeo no feed unificado ----------

  function photoCard(p) {
    var likeBtn = h("button", { class: "act" + (p.liked ? " on" : ""), type: "button" },
      (p.liked ? "❤️ " : "🤍 ") + p.likes);
    likeBtn.addEventListener("click", function () {
      likeBtn.disabled = true;
      api("/photos/" + p.id + "/like", { method: "POST", body: {} }).then(function (d) {
        p.liked = d.liked; p.likes = d.likes;
        likeBtn.textContent = (d.liked ? "❤️ " : "🤍 ") + d.likes;
        likeBtn.classList.toggle("on", d.liked);
      }).catch(function (e) { toast(e.message); }).then(function () { likeBtn.disabled = false; });
    });
    var countEl = h("b", {}, p.comments || 0);
    var commentsWrap = h("div", {});
    var commentsOpen = false;
    var commentBtn = h("button", { class: "act", type: "button",
      "aria-label": "Comentar", title: "Comentar" }, "💬 ", countEl);
    var card = h("article", { class: "card photo-post" });
    commentBtn.addEventListener("click", function () {
      commentsOpen = !commentsOpen;
      commentsWrap.replaceChildren();
      if (commentsOpen) commentsWrap.append(genericComments("photo", p.id, countEl));
    });
    var actions = h("div", { class: "post-actions" }, likeBtn, commentBtn);
    saveShareButtons("photo", p).forEach(function (b) { actions.append(b); });
    card.append(
      h("div", { class: "photo-head" },
        avatar(p.author_name, p.author_username, null, p.author_has_avatar),
        h("div", { class: "photo-meta" },
          h("a", { class: "who", href: "#/u/" + p.author_username },
            p.author_name + (p.author_is_verified ? " ✔️" : "")),
          h("span", { class: "muted", style: "display:block;font-size:12.5px" },
            "@" + p.author_username + " · " + timeAgo(p.created_at),
            viewsBadge(p) ? " · " : null, viewsBadge(p))),
        postMenu("photo", p, card, { isAuthor: p.mine, canDelete: me.is_admin })),
      statusBanner(p),
      h("img", { class: "photo-img", src: "/api/photos/" + p.id + "/image",
                 alt: p.caption || "Foto da comunidade", loading: "lazy" }),
      p.caption ? h("p", { class: "photo-caption" },
        h("b", {}, "@" + p.author_username + " "), p.caption) : null,
      actions, commentsWrap);
    observeView(card, "photo", p, p.mine);
    return card;
  }

  function reelFeedCard(r) {
    var video = h("video", { class: "feed-video", src: "/api/reels/" + r.id + "/video",
      controls: true, playsinline: true, preload: "metadata" });
    var likeBtn = h("button", { class: "act" + (r.liked ? " on" : ""), type: "button" },
      (r.liked ? "❤️ " : "🤍 ") + r.likes);
    likeBtn.addEventListener("click", function () {
      likeBtn.disabled = true;
      api("/reels/" + r.id + "/like", { method: "POST", body: {} }).then(function (d) {
        r.liked = d.liked; r.likes = d.likes;
        likeBtn.textContent = (d.liked ? "❤️ " : "🤍 ") + d.likes;
        likeBtn.classList.toggle("on", d.liked);
      }).catch(function (e) { toast(e.message); }).then(function () { likeBtn.disabled = false; });
    });
    var countEl = h("b", {}, r.comments || 0);
    var commentsWrap = h("div", {});
    var commentsOpen = false;
    var commentBtn = h("button", { class: "act", type: "button",
      "aria-label": "Comentar", title: "Comentar" }, "💬 ", countEl);
    var card = h("article", { class: "card photo-post" });
    commentBtn.addEventListener("click", function () {
      commentsOpen = !commentsOpen;
      commentsWrap.replaceChildren();
      if (commentsOpen) commentsWrap.append(genericComments("reel", r.id, countEl));
    });
    var fullBtn = h("button", { class: "act", type: "button",
      "aria-label": "Tela cheia", title: "Tela cheia" }, "⛶");
    fullBtn.addEventListener("click", function () {
      if (video.requestFullscreen) video.requestFullscreen().catch(function () {});
      else if (video.webkitEnterFullscreen) video.webkitEnterFullscreen();
      video.play().catch(function () {});
    });
    var actions = h("div", { class: "post-actions" }, likeBtn, commentBtn, fullBtn);
    saveShareButtons("reel", r).forEach(function (b) { actions.append(b); });
    card.append(
      h("div", { class: "photo-head" },
        avatar(r.author_name, r.author_username, null, r.author_has_avatar),
        h("div", { class: "photo-meta" },
          h("a", { class: "who", href: "#/u/" + r.author_username },
            r.author_name + (r.author_is_verified ? " ✔️" : "")),
          h("span", { class: "muted", style: "display:block;font-size:12.5px" },
            "@" + r.author_username + " · 🎬 Reel · " + timeAgo(r.created_at),
            viewsBadge(r) ? " · " : null, viewsBadge(r))),
        postMenu("reel", r, card, { isAuthor: r.mine, canDelete: me.is_admin })),
      statusBanner(r), video,
      r.caption ? h("p", { class: "photo-caption" },
        h("b", {}, "@" + r.author_username + " "), r.caption) : null,
      actions, commentsWrap);
    observeView(card, "reel", r, r.mine);
    return card;
  }

  function feedItemCard(item) {
    var card = item.kind === "photo" ? photoCard(item)
      : item.kind === "reel" ? reelFeedCard(item) : postCard(item);
    if (item.shared_by) {
      var wrap = h("div", {});
      wrap.append(h("p", { class: "shared-by" },
        "↗ ", h("a", { href: "#/u/" + item.shared_by.username },
          item.shared_by.mine ? "Você" : item.shared_by.name),
        " compartilhou"), card);
      return wrap;
    }
    return card;
  }

  // Feed unificado cronológico: rolar carrega mais (cursor, sem repetir).
  function unifiedFeed(query, emptyText) {
    var wrap = h("div", {});
    var list = h("div", {});
    var more = h("button", { class: "link-btn more", type: "button", hidden: true }, "Ver mais");
    var sentinel = h("div", { class: "feed-sentinel" });
    var cursor = null;
    var loading = false;
    var done = false;

    function load() {
      if (loading || done) return Promise.resolve();
      loading = true;
      more.disabled = true;
      var qs = new URLSearchParams(query);
      if (cursor) qs.set("before", cursor);
      return api("/feed?" + qs.toString()).then(function (d) {
        var empty = list.querySelector(".empty"); if (empty) empty.remove();
        d.items.forEach(function (item) { list.append(feedItemCard(item)); });
        cursor = d.next_cursor;
        done = !d.has_more;
        more.hidden = done;
        if (!list.children.length) list.append(h("p", { class: "empty" }, emptyText));
      }).catch(function (e) {
        list.append(h("p", { class: "error-text" }, e.message));
        done = true; more.hidden = true;
      }).then(function () { loading = false; more.disabled = false; });
    }
    more.addEventListener("click", load);
    if ("IntersectionObserver" in window) {
      var io = new IntersectionObserver(function (entries) {
        if (entries.some(function (e) { return e.isIntersecting; })) load();
      }, { rootMargin: "600px" });
      io.observe(sentinel);
    }
    wrap.append(list, sentinel, more);
    load();
    return {
      el: wrap,
      prepend: function (p) {
        if (!p || p.status !== "approved") return;
        var empty = list.querySelector(".empty"); if (empty) empty.remove();
        list.prepend(feedItemCard(Object.assign({ kind: "post" }, p)));
      }
    };
  }

  // ---------- stories (somem em 24 horas) ----------

  function storyUploadDialog(onDone) {
    modal("Novo story", function (close) {
      var file = h("input", { type: "file", hidden: true,
        accept: "image/jpeg,image/png,image/webp,video/mp4,video/webm",
        "aria-label": "Foto ou vídeo do story" });
      var caption = h("input", { type: "text", maxlength: "280",
        placeholder: "Legenda (opcional)", "aria-label": "Legenda" });
      var err = h("p", { class: "error-text", hidden: true });
      var chosen = null; // { file, duration } — câmera ou galeria
      var chosenBox = h("div", { class: "media-chosen" });
      function setChosen(f, duration) {
        chosen = f ? { file: f, duration: duration || null } : null;
        chosenBox.replaceChildren();
        err.hidden = true;
        if (!f) return;
        var url = URL.createObjectURL(f);
        chosenBox.append(/^video\//.test(f.type)
          ? h("video", { src: url, controls: true, playsinline: true, preload: "metadata" })
          : h("img", { src: url, alt: "Prévia do story" }));
      }
      file.addEventListener("change", function () {
        setChosen(file.files && file.files[0], null);
        file.value = "";
      });
      var pickRow = mediaPickRow([
        { label: "📷 Tirar foto", onclick: function () {
            openCamera("photo", { title: "Tirar foto do story" },
              function (f) { setChosen(f, null); }, file);
          } },
        { label: "🎥 Gravar vídeo", onclick: function () {
            openCamera("video", { title: "Gravar vídeo do story", maxSeconds: 60 },
              function (f, meta) { setChosen(f, meta && meta.duration); }, file);
          } },
        { label: "🖼️ Escolher da galeria", ghost: true, onclick: function () { file.click(); } }
      ]);
      var send = h("button", { class: "btn", type: "button" }, "Publicar story");
      send.addEventListener("click", function () {
        var f = chosen && chosen.file;
        err.hidden = true;
        if (!f) { err.textContent = "Escolha uma foto ou vídeo."; err.hidden = false; return; }
        var isVideo = /^video\/(mp4|webm)$/.test(f.type);
        var isPhoto = /^image\/(jpeg|png|webp)$/.test(f.type);
        if (!isVideo && !isPhoto) {
          err.textContent = "Envie foto JPG/PNG/WebP ou vídeo MP4/WebM."; err.hidden = false; return;
        }
        if (f.size > (isVideo ? 20 : 5) * 1024 * 1024) {
          err.textContent = isVideo ? "Vídeo grande demais (máximo 20 MB)."
            : "Foto grande demais (máximo 5 MB).";
          err.hidden = false; return;
        }
        function upload(blob, type, duration) {
          send.disabled = true; send.textContent = "Enviando…";
          var qs = "?caption=" + encodeURIComponent(caption.value.trim()) +
            (duration ? "&duration=" + Math.round(duration) : "");
          fetch("/api/stories" + qs, {
            method: "POST", credentials: "same-origin",
            headers: { "Content-Type": type }, body: blob
          }).then(function (r) {
            return r.json().catch(function () { return {}; }).then(function (body) {
              if (!r.ok) throw new Error(body.error || "Não foi possível publicar o story.");
              close(); toast("Story publicado! Some em 24 horas. ⏰");
              if (onDone) onDone();
            });
          }).catch(function (e) {
            err.textContent = e.message; err.hidden = false;
            send.disabled = false; send.textContent = "Publicar story";
          });
        }
        if (isVideo) {
          // Vídeo gravado aqui dentro já vem com a duração medida
          // (o arquivo WebM gravado nem sempre traz duração legível).
          if (chosen.duration) { upload(f, f.type, chosen.duration); return; }
          var probe = document.createElement("video");
          probe.preload = "metadata";
          var url = URL.createObjectURL(f);
          probe.onloadedmetadata = function () {
            URL.revokeObjectURL(url);
            if (isFinite(probe.duration) && probe.duration > 61) {
              err.textContent = "O vídeo precisa ter no máximo 60 segundos.";
              err.hidden = false; return;
            }
            upload(f, f.type, isFinite(probe.duration) ? probe.duration : 0);
          };
          probe.onerror = function () {
            URL.revokeObjectURL(url);
            err.textContent = "Não consegui ler esse vídeo. Tente outro.";
            err.hidden = false;
          };
          probe.src = url;
        } else {
          var reader = new FileReader();
          reader.onerror = function () {
            err.textContent = "Não consegui ler essa imagem. Tente outra."; err.hidden = false;
          };
          reader.onload = function () {
            var img = new Image();
            img.onerror = reader.onerror;
            img.onload = function () {
              var scale = Math.min(1, 1080 / Math.max(img.naturalWidth, img.naturalHeight));
              var canvas = document.createElement("canvas");
              canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
              canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
              canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
              canvas.toBlob(function (blob) {
                if (!blob) { reader.onerror(); return; }
                upload(blob, "image/jpeg", 0);
              }, "image/jpeg", 0.85);
            };
            img.src = reader.result;
          };
          reader.readAsDataURL(f);
        }
      });
      return h("div", {},
        h("p", { class: "muted", style: "margin:0 0 12px" },
          "Foto ou vídeo de até 60 segundos. O story some sozinho em 24 horas."),
        h("div", { class: "field" }, h("label", {}, "Foto ou vídeo"), pickRow, file, chosenBox),
        h("div", { class: "field" }, h("label", {}, "Legenda"), caption),
        err,
        h("div", { class: "modal-actions" },
          h("button", { class: "btn ghost", type: "button", onclick: close }, "Cancelar"), send));
    });
  }

  function storyViewer(group, onChanged) {
    var idx = 0;
    var overlay = h("div", { class: "story-overlay", role: "dialog", "aria-label": "Stories de " + group.author_name });
    var mediaBox = h("div", { class: "story-media" });
    var captionEl = h("p", { class: "story-caption" });
    var progress = h("div", { class: "story-progress" });
    var timer = null;
    function close() { clearTimeout(timer); overlay.remove(); if (onChanged) onChanged(); }
    function show() {
      clearTimeout(timer);
      var story = group.stories[idx];
      if (!story) { close(); return; }
      progress.replaceChildren.apply(progress, group.stories.map(function (_, i) {
        return h("span", { class: i <= idx ? "on" : "" });
      }));
      captionEl.textContent = story.caption || "";
      var media;
      if (story.kind === "video") {
        media = h("video", { src: "/api/stories/" + story.id + "/media",
          autoplay: true, playsinline: true, controls: true });
        media.addEventListener("ended", next);
      } else {
        media = h("img", { src: "/api/stories/" + story.id + "/media", alt: story.caption || "Story" });
        timer = setTimeout(next, 6000);
      }
      mediaBox.replaceChildren(media);
      api("/stories/" + story.id + "/view", { method: "POST", body: {} }).catch(function () {});
      drawActions(story);
    }
    function next() { idx++; show(); }
    function prev() { if (idx > 0) { idx--; show(); } }
    var actions = h("div", { class: "story-actions" });
    function drawActions(story) {
      actions.replaceChildren();
      if (story.mine || me.is_admin) {
        actions.append(h("button", { class: "btn danger", type: "button", onclick: function () {
          if (!window.confirm("Apagar este story agora?")) return;
          api("/stories/" + story.id, { method: "DELETE" }).then(function () {
            toast("Story apagado."); close();
          }).catch(function (e) { toast(e.message); });
        } }, "🗑️ Apagar"));
      } else {
        actions.append(h("button", { class: "btn ghost", type: "button", onclick: function () {
          modal("Denunciar story", function (closeModal) {
            var sel = h("select", {}, Object.keys(REASONS).map(function (k) {
              return h("option", { value: k }, REASONS[k]);
            }));
            var go = h("button", { class: "btn", type: "button" }, "Enviar denúncia");
            go.addEventListener("click", function () {
              api("/stories/" + story.id + "/report", { method: "POST", body: { reason: sel.value } })
                .then(function () {
                  closeModal(); toast("Denúncia enviada. O story saiu do ar."); close();
                }).catch(function (e) { toast(e.message); });
            });
            return h("div", {}, h("label", {}, "Motivo"), sel,
              h("div", { class: "modal-actions" },
                h("button", { class: "btn ghost", type: "button", onclick: closeModal }, "Cancelar"), go));
          });
        } }, "Denunciar"));
      }
    }
    overlay.append(
      progress,
      h("div", { class: "story-head" },
        avatar(group.author_name, group.author_username, "avatar-sm", group.author_has_avatar),
        h("b", {}, group.mine ? "Seu story" : group.author_name),
        h("button", { class: "story-close", type: "button", "aria-label": "Fechar", onclick: close }, "✕")),
      mediaBox, captionEl,
      h("button", { class: "story-nav prev", type: "button", "aria-label": "Anterior", onclick: prev }, "‹"),
      h("button", { class: "story-nav next", type: "button", "aria-label": "Próximo", onclick: next }, "›"),
      actions);
    document.body.append(overlay);
    show();
  }

  function storiesRail() {
    var rail = h("div", { class: "stories-rail" });
    function load() {
      return api("/stories").then(function (d) {
        rail.replaceChildren();
        var addBtn = h("button", { class: "story-ring add", type: "button" },
          avatar(me.name, me.username, null, me.has_avatar),
          h("span", { class: "story-plus" }, "+"),
          h("small", {}, "Seu story"));
        addBtn.addEventListener("click", function () {
          if (!d.can_post) {
            toast(d.trust && d.trust.posting_blocked
              ? "Sua conta está bloqueada de postar pela moderação."
              : "Story é só para conta confiável (ele some em 24h e não espera aprovação). Faltam " +
                (d.trust ? d.trust.missing : 3) + " post(s) aprovado(s) para a sua virar confiável.");
            return;
          }
          storyUploadDialog(load);
        });
        rail.append(addBtn);
        d.groups.forEach(function (g) {
          if (g.mine) {
            var mineBtn = h("button", { class: "story-ring mine", type: "button" },
              avatar(g.author_name, g.author_username, null, g.author_has_avatar),
              h("small", {}, "Ver o meu"));
            mineBtn.addEventListener("click", function () { storyViewer(g, load); });
            rail.append(mineBtn);
            return;
          }
          var btn = h("button", { class: "story-ring" + (g.all_seen ? " seen" : ""), type: "button" },
            avatar(g.author_name, g.author_username, null, g.author_has_avatar),
            h("small", {}, g.author_name.split(" ")[0]));
          btn.addEventListener("click", function () { storyViewer(g, load); });
          rail.append(btn);
        });
      }).catch(function () { rail.replaceChildren(); });
    }
    load();
    return rail;
  }

  // ---------- salvos e busca ----------

  function renderSaved() {
    view.append(h("h1", { class: "view-title" }, "🔖 Salvos"));
    return api("/saved").then(function (d) {
      if (!d.items.length) {
        view.append(h("p", { class: "empty" },
          "Nada salvo ainda. Toque em 🔖 Salvar em qualquer post para guardar aqui."));
        return;
      }
      d.items.forEach(function (item) { view.append(feedItemCard(item)); });
    });
  }

  function renderSearch() {
    var input = h("input", { class: "searchbox", type: "search",
      placeholder: "Buscar pessoas e posts…", "aria-label": "Buscar" });
    var people = h("div", {});
    var posts = h("div", {});
    var timer;
    function load() {
      var q = input.value.trim();
      if (q.length < 2) {
        people.replaceChildren(h("p", { class: "empty" }, "Digite pelo menos 2 letras para buscar pessoas e posts."));
        posts.replaceChildren();
        return;
      }
      api("/users?q=" + encodeURIComponent(q)).then(function (d) {
        people.replaceChildren(h("h2", { class: "view-title", style: "font-size:18px" }, "Pessoas"));
        if (!d.users.length) people.append(h("p", { class: "empty" }, "Ninguém encontrado."));
        d.users.forEach(function (u) { people.append(personRow(u)); });
      }).catch(function (e) { people.replaceChildren(h("p", { class: "error-text" }, e.message)); });
      api("/search/posts?q=" + encodeURIComponent(q)).then(function (d) {
        posts.replaceChildren(h("h2", { class: "view-title", style: "font-size:18px" }, "Posts"));
        if (!d.items.length) posts.append(h("p", { class: "empty" }, "Nenhum post encontrado."));
        d.items.forEach(function (item) { posts.append(feedItemCard(item)); });
      }).catch(function (e) { posts.replaceChildren(h("p", { class: "error-text" }, e.message)); });
    }
    input.addEventListener("input", function () { clearTimeout(timer); timer = setTimeout(load, 300); });
    view.append(h("h1", { class: "view-title" }, "🔎 Buscar"), input, people, posts);
    load();
    return Promise.resolve();
  }


  function renderHome() {
    var scope = "all";
    var category = "";
    var feedBox = h("div", {});
    var segAll = h("button", { type: "button", class: "on" }, "Todos");
    var segFol = h("button", { type: "button" }, "Seguindo");
    var catFilter = h("select", { class: "cat-filter", "aria-label": "Filtrar por categoria" },
      h("option", { value: "" }, "Todas as categorias"),
      Object.keys(CATEGORIES).map(function (k) { return h("option", { value: k }, CATEGORIES[k]); }));
    var feed;

    function loadFeed() {
      feedBox.replaceChildren();
      var query = {};
      if (scope === "following") query.scope = "following";
      if (category) query.category = category;
      feed = unifiedFeed(query,
        category
          ? "Ainda não há publicações nesta categoria. Que tal ser a primeira pessoa a compartilhar?"
          : scope === "following"
            ? "Aqui aparecem as publicações de quem você segue. Encontre pessoas na aba Pessoas."
            : "Ainda não há publicações. Seja a primeira pessoa a compartilhar algo!");
      feedBox.append(feed.el);
    }
    catFilter.addEventListener("change", function () { category = catFilter.value; loadFeed(); });
    function pick(which) {
      scope = which;
      segAll.classList.toggle("on", which === "all");
      segFol.classList.toggle("on", which === "following");
      loadFeed();
    }
    segAll.addEventListener("click", function () { pick("all"); });
    segFol.addEventListener("click", function () { pick("following"); });

    view.append(h("h1", { class: "view-title" }, "Início"), storiesRail());
    return api("/groups?mine=1").then(function (d) {
      view.append(composer({ groups: d.groups, onPosted: function (p) { if (feed) feed.prepend(p); } }));
      view.append(h("div", { class: "seg" }, segAll, segFol), catFilter, feedBox);
      loadFeed();
    });
  }

  // ---------- Bíblia ----------

  function renderBible() {
    var translation = "arc1911";
    var bookId = "JHN";
    var chapter = 1;

    var verseCard = h("section", { class: "card verse-card" },
      h("span", { class: "eyebrow" }, "VERSÍCULO DO DIA"),
      h("p", { class: "verse-text" }, "Carregando…"));
    var chapterBox = h("div", {});
    var discussBox = h("div", {});

    var transSel = h("select", { class: "wide", "aria-label": "Tradução" },
      Object.keys(TRANSLATIONS).map(function (k) {
        return h("option", { value: k }, TRANSLATIONS[k]);
      }));
    var bookSel = h("select", { "aria-label": "Livro" },
      ["AT", "NT"].map(function (testament) {
        return h("optgroup", { label: testament === "AT" ? "Antigo Testamento" : "Novo Testamento" },
          BOOKS.filter(function (b) { return b[3] === testament; }).map(function (b) {
            return h("option", { value: b[0] }, b[1]);
          }));
      }));
    bookSel.value = bookId;
    var chapterSel = h("select", { "aria-label": "Capítulo" });

    function fillChapters() {
      var book = BOOKS.filter(function (b) { return b[0] === bookId; })[0];
      chapterSel.replaceChildren();
      for (var i = 1; i <= book[2]; i++) chapterSel.append(h("option", { value: i }, String(i)));
      chapterSel.value = String(chapter);
    }

    function loadChapter() {
      chapterBox.replaceChildren(h("p", { class: "empty" }, "Carregando o capítulo…"));
      discussBox.replaceChildren();
      return api("/bible/" + translation + "/" + bookId + "/" + chapter).then(function (d) {
        var book = BOOKS.filter(function (b) { return b[0] === bookId; })[0];
        var text = h("div", { class: "chapter-text" },
          d.verses.map(function (v) {
            return h("p", {}, h("span", { class: "verse-num" }, v.verse), v.text);
          }));
        var prev = h("button", { class: "btn ghost", type: "button" }, "← Anterior");
        var next = h("button", { class: "btn ghost", type: "button" }, "Próximo →");
        prev.disabled = chapter <= 1;
        next.disabled = chapter >= book[2];
        prev.addEventListener("click", function () { chapter--; chapterSel.value = String(chapter); loadChapter(); });
        next.addEventListener("click", function () { chapter++; chapterSel.value = String(chapter); loadChapter(); });

        chapterBox.replaceChildren(h("section", { class: "card" },
          h("h2", { style: "margin:0 0 4px;font:800 20px Manrope,sans-serif;color:#142a43" },
            bookName(bookId) + " " + chapter),
          h("p", { class: "muted", style: "margin:0 0 14px;font-size:13px" }, d.translation_name),
          text,
          h("div", { class: "chapter-nav" }, prev, next)));

        discussBox.replaceChildren(
          h("h2", { style: "font:800 18px Manrope,sans-serif;color:#142a43;margin:18px 0 10px" },
            "Conversar sobre " + bookName(bookId) + " " + chapter),
          composer({
            category: "pergunta",
            bibleReference: bookName(bookId) + " " + chapter,
            placeholder: "O que Deus falou com você neste capítulo? Compartilhe ou pergunte…",
            onPosted: function () {
              toast("Publicado! Veja na aba Início. 🙏");
              window.location.hash = "#/";
            }
          }));
      }).catch(function (e) {
        chapterBox.replaceChildren(h("p", { class: "empty" }, e.message));
      });
    }

    function loadDailyVerse() {
      var now = new Date();
      var start = new Date(now.getFullYear(), 0, 0);
      var dayOfYear = Math.floor((now - start) / 86400000);
      var pick = DAILY_VERSES[dayOfYear % DAILY_VERSES.length];
      return api("/bible/" + translation + "/" + pick[0] + "/" + pick[1], { allow401: true })
        .then(function (d) {
          var verse = d.verses.filter(function (v) { return v.verse === pick[2]; })[0];
          if (!verse) throw new Error("sem versículo");
          verseCard.replaceChildren(
            h("span", { class: "eyebrow" }, "VERSÍCULO DO DIA"),
            h("p", { class: "verse-text" }, "“" + verse.text + "”"),
            h("span", { class: "verse-ref" },
              (bookName(pick[0]) + " " + pick[1] + ":" + pick[2]).toUpperCase()));
        }).catch(function () {
          verseCard.replaceChildren(
            h("span", { class: "eyebrow" }, "VERSÍCULO DO DIA"),
            h("p", { class: "verse-text" }, "“A tua palavra é lâmpada para os meus pés e luz para o meu caminho.”"),
            h("span", { class: "verse-ref" }, "SALMOS 119:105"));
        });
    }

    var themes = [
      ["Ansiedade", "PHP", 4], ["Fé", "HEB", 11], ["Oração", "MAT", 6],
      ["Amor", "1CO", 13], ["Esperança", "ROM", 8], ["Sabedoria", "PRO", 3],
      ["Consolo", "PSA", 23], ["Gratidão", "PSA", 100]
    ];
    var themeRow = h("div", { class: "theme-row" },
      themes.map(function (t) {
        return h("button", { type: "button", onclick: function () {
          bookId = t[1]; chapter = t[2];
          bookSel.value = bookId; fillChapters(); loadChapter();
        } }, t[0]);
      }));

    transSel.addEventListener("change", function () {
      translation = transSel.value; loadChapter(); loadDailyVerse();
    });
    bookSel.addEventListener("change", function () {
      bookId = bookSel.value; chapter = 1; fillChapters(); loadChapter();
    });
    chapterSel.addEventListener("change", function () {
      chapter = Number(chapterSel.value); loadChapter();
    });

    view.append(
      h("h1", { class: "view-title" }, "Bíblia"),
      verseCard,
      h("p", { class: "muted", style: "margin:0 0 10px;font-size:14px" }, "Estudar por tema:"),
      themeRow,
      h("div", { class: "bible-controls" }, transSel, bookSel, chapterSel),
      chapterBox,
      discussBox,
      h("p", { class: "muted", style: "font-size:12px;text-align:center;margin-top:16px" },
        "Texto de tradução de domínio público/licença livre, via bible-api.com."));
    fillChapters();
    loadDailyVerse();
    return loadChapter();
  }

  // ---------- Notificações ----------

  function renderNotifications() {
    view.append(h("h1", { class: "view-title" }, "Notificações"));
    return api("/notifications").then(function (d) {
      setBadge("notif-badge", 0);
      setBadge("msg-badge", d.unread_messages);
      if (!d.notifications.length) {
        view.append(h("p", { class: "empty" },
          "Nenhuma notificação por aqui ainda. Quando alguém comentar, der “Amém”, seguir você ou mandar mensagem, aparece aqui."));
      }
      d.notifications.forEach(function (n) {
        var actor = n.actor_name || "Alguém";
        var text;
        var href = "#/";
        if (n.type === "comment") {
          text = actor + " comentou no seu post.";
          if (n.post_id) href = "#/post/" + n.post_id;
          else if (n.photo_id) href = "#/fotos";
          else if (n.reel_id) href = "#/reels";
        } else if (n.type === "amen") {
          text = actor + (n.post_category === "oracao"
            ? " está orando pelo seu pedido. 🙏"
            : " deu “Amém” na sua publicação. 🙏");
          if (n.post_id) href = "#/post/" + n.post_id;
        } else if (n.type === "follow") {
          text = actor + " começou a seguir você.";
          if (n.actor_username) href = "#/u/" + n.actor_username;
        } else if (n.type === "message") {
          text = actor + " enviou uma mensagem para você.";
          if (n.actor_username) href = "#/mensagens/" + n.actor_username;
        } else if (n.type === "prayer_answered") {
          text = actor + " marcou o pedido de oração como respondido. 🙌";
          if (n.post_id) href = "#/post/" + n.post_id;
        } else if (n.type === "like") {
          text = actor + " curtiu seu " + (n.photo_id ? "post de foto." : "vídeo.") + " ❤️";
          href = n.photo_id ? "#/fotos" : "#/reels";
        } else if (n.type === "comment_reply") {
          text = actor + " respondeu seu comentário.";
          if (n.post_id) href = "#/post/" + n.post_id;
          else if (n.photo_id) href = "#/fotos";
          else if (n.reel_id) href = "#/reels";
        } else if (n.type === "share") {
          text = actor + " compartilhou seu post. ↗";
          if (n.post_id) href = "#/post/" + n.post_id;
          else if (n.photo_id) href = "#/fotos";
          else if (n.reel_id) href = "#/reels";
        } else if (n.type === "post_approved") {
          text = "Seu post foi aprovado e já está no feed! 🙏";
          if (n.post_id) href = "#/post/" + n.post_id;
          else if (n.photo_id) href = "#/fotos";
          else if (n.reel_id) href = "#/reels";
        } else if (n.type === "post_rejected") {
          text = "Seu post foi recusado pela moderação." +
            (n.rejection_reason ? " Motivo: " + n.rejection_reason : "");
          href = "#/perfil";
        } else if (n.type === "group_join") {
          text = actor + " entrou no seu grupo" + (n.group_name ? " " + n.group_name : "") + ".";
          if (n.group_id) href = "#/grupo/" + n.group_id;
        } else {
          text = actor + " interagiu com você.";
        }
        view.append(h("a", { class: "card notif" + (n.read_at ? "" : " unread"), href: href },
          avatar(actor, n.actor_username, null, n.actor_has_avatar),
          h("div", { style: "flex:1;min-width:0" },
            h("span", { style: "font-weight:600;color:#142a43" }, text),
            n.post_snippet ? h("p", {}, "“" + n.post_snippet + "”") : null),
          h("span", { class: "when" }, timeAgo(n.created_at))));
      });
      return api("/notifications/read", { method: "POST" }).catch(function () {});
    });
  }

  // ---------- Mensagens diretas ----------

  function renderConversations() {
    view.append(h("h1", { class: "view-title" }, "Mensagens"));
    return api("/conversations").then(function (d) {
      if (!d.conversations.length) {
        view.append(h("p", { class: "empty" },
          "Nenhuma conversa ainda. Encontre pessoas na aba Pessoas e toque em Mensagem no perfil dela."));
        return;
      }
      d.conversations.forEach(function (c) {
        view.append(h("a", { class: "card person", href: "#/mensagens/" + c.username, style: "text-decoration:none;color:inherit" },
          avatar(c.name, c.username, null, c.has_avatar),
          h("div", { class: "person-info" },
            h("span", { style: "font-weight:700;color:#142a43;font-size:16px" }, c.name),
            h("span", {}, (c.last_mine ? "Você: " : "") + (c.last_body || ""))),
          c.unread ? h("span", { class: "badge" }, c.unread) : null,
          h("span", { class: "muted", style: "font-size:12px;white-space:nowrap" }, timeAgo(c.last_at))));
      });
    });
  }

  var chatTimer = null;
  function renderChat(username) {
    var list = h("div", { class: "chat-list" });
    var head = h("div", {});
    var formBox = h("div", {});
    view.append(
      h("p", {}, h("a", { class: "muted", href: "#/mensagens" }, "← Todas as conversas")),
      head, list, formBox);

    function drawMessages(messages) {
      list.replaceChildren();
      if (!messages.length) {
        list.append(h("p", { class: "empty" }, "Nenhuma mensagem ainda. Que tal um “A paz do Senhor!”? 🙏"));
      }
      messages.forEach(function (m) {
        var bubble = h("div", { class: "bubble " + (m.mine ? "mine" : "theirs") },
          m.body,
          h("span", { class: "when" }, timeAgo(m.created_at)));
        if (!m.mine) {
          bubble.append(h("button", { class: "report-msg", type: "button", onclick: function () {
            reportDialog("message", m.id);
          } }, "Denunciar"));
        }
        list.append(bubble);
      });
      window.scrollTo(0, document.body.scrollHeight);
    }

    function load() {
      return api("/conversations/" + encodeURIComponent(username)).then(function (d) {
        var headRow = h("div", { class: "chat-head" },
          avatar(d.user.name, d.user.username, null, d.user.has_avatar),
          h("h1", { class: "view-title", style: "margin:0;flex:1;min-width:0" },
            h("a", { href: "#/u/" + d.user.username, style: "color:inherit" }, d.user.name)));
        if (d.can_send && d.mutual) {
          headRow.append(h("button", { class: "btn", type: "button", onclick: function () {
            startCall(d.user);
          } }, "📹 Videochamada"));
        }
        head.replaceChildren(headRow);
        drawMessages(d.messages);
        refreshBadges();
        if (!d.can_send) {
          formBox.replaceChildren(h("p", { class: "empty" },
            "Não é possível enviar mensagens nesta conversa agora."));
          return;
        }
        if (!formBox.children.length) {
          var input = h("input", { type: "text", maxlength: "2000", placeholder: "Escreva uma mensagem…", "aria-label": "Mensagem" });
          var send = h("button", { class: "btn", type: "button" }, "Enviar");
          function submit() {
            var body = input.value.trim();
            if (!body) { input.focus(); return; }
            send.disabled = true;
            api("/conversations/" + encodeURIComponent(username) + "/messages", {
              method: "POST", body: { body: body }
            }).then(function () {
              input.value = "";
              return load();
            }).catch(function (e) { toast(e.message); })
              .then(function () { send.disabled = false; input.focus(); });
          }
          send.addEventListener("click", submit);
          input.addEventListener("keydown", function (e) {
            if (e.key === "Enter") { e.preventDefault(); submit(); }
          });
          formBox.replaceChildren(h("div", { class: "chat-form" }, input, send));
        }
      });
    }

    return load().then(function () {
      // Atualiza a conversa de tempos em tempos enquanto ela está aberta.
      chatTimer = setInterval(function () {
        if (window.location.hash.indexOf("#/mensagens/") === 0) load().catch(function () {});
      }, 15000);
    });
  }

  function renderPost(id) {
    view.append(h("p", {}, h("a", { class: "muted", href: "#/" }, "← Voltar ao início")));
    return api("/posts/" + encodeURIComponent(id)).then(function (d) {
      view.append(postCard(d.post));
    });
  }

  function groupCard(g, refresh) {
    var isMember = !!g.my_role;
    var btn = h("button", { class: "btn" + (isMember ? " ghost" : ""), type: "button" }, isMember ? "Abrir" : "Entrar no grupo");
    btn.addEventListener("click", function () {
      if (isMember) { window.location.hash = "#/grupo/" + g.id; return; }
      btn.disabled = true;
      api("/groups/" + g.id + "/join", { method: "POST" }).then(function () { window.location.hash = "#/grupo/" + g.id; })
        .catch(function (e) { toast(e.message); btn.disabled = false; });
    });
    return h("article", { class: "card group-card" },
      h("h3", {}, h("a", { href: "#/grupo/" + g.id }, g.name)),
      g.description ? h("p", {}, g.description) : null,
      h("div", { class: "group-foot" }, h("span", {}, g.member_count + (g.member_count === 1 ? " membro" : " membros")), btn));
  }

  function createGroupDialog(onCreated) {
    modal("Criar grupo", function (close) {
      var name = h("input", { id: "g-name", type: "text", maxlength: "100", placeholder: "Ex.: Estudo de Romanos" });
      var desc = h("textarea", { id: "g-desc", rows: "3", maxlength: "1000", placeholder: "Sobre o que é este grupo?" });
      var err = h("p", { class: "error-text", hidden: true });
      var send = h("button", { class: "btn", type: "button" }, "Criar grupo");
      send.addEventListener("click", function () {
        send.disabled = true; err.hidden = true;
        api("/groups", { method: "POST", body: { name: name.value, description: desc.value } })
          .then(function (d) { close(); onCreated(d.id); })
          .catch(function (e) { err.textContent = e.message; err.hidden = false; send.disabled = false; });
      });
      return h("div", {}, h("label", { for: "g-name" }, "Nome do grupo"), name, h("label", { for: "g-desc" }, "Descrição (opcional)"), desc, err,
        h("div", { class: "modal-actions" }, h("button", { class: "btn ghost", type: "button", onclick: close }, "Cancelar"), send));
    });
  }

  function renderGroups() {
    var results = h("div", {});
    var search = h("input", { class: "searchbox", type: "search", placeholder: "Buscar grupos…", "aria-label": "Buscar grupos" });
    var timer;
    function load() {
      return api("/groups?q=" + encodeURIComponent(search.value.trim())).then(function (d) {
        results.replaceChildren();
        if (!d.groups.length) results.append(h("p", { class: "empty" }, "Nenhum grupo encontrado. Que tal criar o primeiro?"));
        d.groups.forEach(function (g) { results.append(groupCard(g)); });
      }).catch(function (e) { results.replaceChildren(h("p", { class: "error-text" }, e.message)); });
    }
    search.addEventListener("input", function () { clearTimeout(timer); timer = setTimeout(load, 300); });
    view.append(h("h1", { class: "view-title" }, "Grupos",
      h("button", { class: "btn", type: "button", onclick: function () { createGroupDialog(function (id) { window.location.hash = "#/grupo/" + id; }); } }, "Criar grupo")),
      search, results);
    return load();
  }

  function renderGroup(id) {
    return api("/groups/" + encodeURIComponent(id)).then(function (d) {
      var g = d.group;
      var isMember = !!g.my_role;
      var head = h("div", { class: "card" },
        h("h1", { class: "view-title", style: "margin-bottom:6px" }, g.name),
        g.description ? h("p", { class: "profile-bio", style: "margin-top:0" }, g.description) : null,
        h("p", { class: "profile-facts" }, g.member_count + (g.member_count === 1 ? " membro" : " membros")));
      var actions = h("div", { class: "profile-actions" });
      if (!isMember) {
        actions.append(h("button", { class: "btn", type: "button", onclick: function () {
          api("/groups/" + g.id + "/join", { method: "POST" }).then(route).catch(function (e) { toast(e.message); });
        } }, "Entrar no grupo"));
      } else if (g.my_role !== "owner") {
        actions.append(h("button", { class: "btn ghost", type: "button", onclick: function () {
          api("/groups/" + g.id + "/join", { method: "DELETE" }).then(route).catch(function (e) { toast(e.message); });
        } }, "Sair do grupo"));
      }
      if (d.can_delete) {
        actions.append(h("button", { class: "btn danger", type: "button", onclick: function () {
          if (!window.confirm("Apagar o grupo e todas as publicações dele? Não dá para desfazer.")) return;
          api("/groups/" + g.id, { method: "DELETE" }).then(function () { toast("Grupo apagado."); window.location.hash = "#/grupos"; })
            .catch(function (e) { toast(e.message); });
        } }, "Apagar grupo"));
      }
      actions.append(h("button", { class: "btn ghost", type: "button", onclick: function () {
        reportDialog("group", g.id);
      } }, "Denunciar grupo"));
      head.append(actions);
      view.append(h("p", {}, h("a", { class: "muted", href: "#/grupos" }, "← Todos os grupos")), head);

      var feed = feedList({ group_id: g.id }, "Ainda não há publicações neste grupo.");
      if (isMember) {
        view.append(composer({ groupId: g.id, placeholder: "Escreva para o grupo…", onPosted: function (p) { feed.prepend(p); } }));
      } else {
        view.append(h("p", { class: "empty" }, "Entre no grupo para publicar."));
      }
      view.append(feed.el);
    });
  }

  function followButton(u, onChange) {
    var btn = h("button", { class: "btn" + (u.is_following ? " ghost" : ""), type: "button" }, u.is_following ? "Seguindo" : "Seguir");
    btn.addEventListener("click", function () {
      btn.disabled = true;
      api("/users/" + u.username + "/follow", { method: u.is_following ? "DELETE" : "POST" }).then(function () {
        u.is_following = !u.is_following;
        btn.textContent = u.is_following ? "Seguindo" : "Seguir";
        btn.classList.toggle("ghost", u.is_following);
        if (onChange) onChange(u);
      }).catch(function (e) { toast(e.message); }).then(function () { btn.disabled = false; });
    });
    return btn;
  }

  // Linha de pessoa reutilizável (listas de seguidores/seguindo).
  function personRow(u, onNavigate) {
    var nameLink = h("a", { href: "#/u/" + u.username }, u.name);
    if (onNavigate) nameLink.addEventListener("click", onNavigate);
    return h("div", { class: "card person" }, avatar(u.name, u.username, null, u.has_avatar),
      h("div", { class: "person-info" }, nameLink,
        h("span", {}, "@" + u.username + (u.follows_me && !u.is_me ? " · segue você" : "")),
        place(u) ? h("span", {}, place(u)) : null),
      u.is_me ? h("span", { class: "muted", style: "font-size:13px" }, "você") : followButton(u));
  }

  function showFollowList(u, kind) {
    var title = kind === "followers" ? "Seguidores" : "Seguindo";
    modal(title + " · " + u.name, function (close) {
      var box = h("div", { class: "follow-list" }, h("p", { class: "empty" }, "Carregando…"));
      api("/users/" + encodeURIComponent(u.username) + "/" + kind).then(function (d) {
        box.replaceChildren();
        if (!d.users.length) {
          box.append(h("p", { class: "empty" }, kind === "followers"
            ? (u.is_me ? "Ainda ninguém segue você. Convide amigos da igreja para o ELO! 🙏"
                       : "Ainda ninguém segue " + u.name + ".")
            : (u.is_me ? "Você ainda não segue ninguém. Encontre pessoas na aba Pessoas."
                       : u.name + " ainda não segue ninguém.")));
          return;
        }
        d.users.forEach(function (person) { box.append(personRow(person, close)); });
      }).catch(function (e) {
        box.replaceChildren(h("p", { class: "error-text" }, e.message));
      });
      return h("div", {}, box,
        h("div", { class: "modal-actions" },
          h("button", { class: "btn ghost", type: "button", onclick: close }, "Fechar")));
    });
  }

  // ---------- Apoio voluntário ----------

  function renderApoie() {
    var box = h("div", {});
    view.append(h("h1", { class: "view-title" }, "💛 Apoie o ELO"), box);
    box.append(h("section", { class: "card apoio-card" },
      h("p", {}, "O ELO é mantido com carinho para a comunidade se encontrar em torno da Palavra. ",
        "Se o projeto tem abençoado você ou a sua igreja, pode contribuir com ", h("b", {}, "qualquer valor"),
        ", de forma totalmente ", h("b", {}, "voluntária"), "."),
      h("p", { class: "muted" }, "A contribuição ajuda a pagar o servidor e o envio de e-mails que mantêm o ELO no ar. ",
        "Não é mensalidade, não desbloqueia nada e não promete benefício espiritual ou material — ",
        "é só uma forma de cuidar junto de um espaço que é de todos. Quem não pode contribuir continua igualmente bem-vindo. 🙏")));
    var actionBox = h("div", {});
    box.append(actionBox);
    return api("/apoio").then(function (d) {
      if (!d.pix_chave && !d.link) {
        actionBox.append(h("section", { class: "card" },
          h("p", { class: "empty" }, "O apoio voluntário ainda está sendo preparado. ",
            "Em breve esta página vai mostrar a chave Pix oficial do ELO. ",
            "Desconfie de qualquer pedido de dinheiro em nome do ELO fora daqui.")));
        return;
      }
      var card = h("section", { class: "card apoio-card" },
        h("h2", { style: "margin:0 0 10px;font:700 17px Manrope,sans-serif;color:#142a43" }, "Como contribuir"));
      if (d.pix_chave) {
        var keyEl = h("code", { class: "pix-key" }, d.pix_chave);
        var copyBtn = h("button", { class: "btn", type: "button" }, "Copiar chave");
        var copiedMsg = h("p", { class: "copied-msg", hidden: true }, "Chave copiada! 💛");
        copyBtn.addEventListener("click", function () {
          function done() {
            copiedMsg.hidden = false;
            copyBtn.textContent = "Chave copiada! ✓";
            toast("Chave copiada! 💛");
            setTimeout(function () { copyBtn.textContent = "Copiar chave"; }, 3000);
          }
          if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(d.pix_chave).then(done).catch(function () {
              toast("Não consegui copiar. Toque e segure na chave para copiar.");
            });
          } else {
            var ta = h("textarea", { style: "position:fixed;opacity:0" });
            ta.value = d.pix_chave;
            document.body.append(ta); ta.select();
            try { document.execCommand("copy"); done(); }
            catch (e) { toast("Não consegui copiar. Toque e segure na chave para copiar."); }
            ta.remove();
          }
        });
        card.append(
          h("p", { class: "muted", style: "margin:0 0 8px" },
            "Copie a chave Pix oficial do ELO e contribua pelo aplicativo do seu banco, com o valor que couber para você:"),
          keyEl,
          h("div", { class: "profile-actions" }, copyBtn),
          copiedMsg);
        if (d.pix_qr) {
          card.append(
            h("p", { class: "muted", style: "margin:16px 0 8px" },
              "Ou escaneie o QR Code Pix no aplicativo do seu banco, escolha o valor e confira o recebedor antes de confirmar:"),
            h("img", { class: "pix-qr", src: d.pix_qr, alt: "QR Code Pix do ELO", width: "240", height: "240" }));
        }
      }
      if (d.link) {
        card.append(h("div", { class: "profile-actions" },
          h("a", { class: "btn", href: d.link, target: "_blank", rel: "noopener noreferrer",
                   style: "display:inline-flex;align-items:center" }, "Contribuir pelo link oficial ↗")));
      }
      card.append(h("p", { class: "muted", style: "font-size:13px;margin:12px 0 0" },
        "Confira o nome de quem recebe antes de confirmar no banco. ",
        "A contribuição é voluntária e feita fora do ELO, direto no seu banco; ",
        "o ELO não processa pagamentos nem guarda dados do seu cartão ou da sua conta."));
      actionBox.append(card);
    }).catch(function (e) {
      actionBox.append(h("p", { class: "error-text" }, e.message));
    });
  }

// ---------- Reels ----------

  var REEL_CATEGORIES = {
    divulgacao: "📣 Divulgação",
    comercial: "🛍️ Comercial",
    cristao: "✝️ Conteúdo Cristão"
  };
  var REEL_STATUS = { pending: "⏳ Pendente de aprovação", approved: "✅ Aprovado", rejected: "❌ Rejeitado" };

  function reelReportDialog(reel, onDone) {
    modal("Denunciar vídeo", function (close) {
      var sel = h("select", { id: "reel-rep-reason" },
        Object.keys(REASONS).map(function (k) { return h("option", { value: k }, REASONS[k]); }));
      var det = h("textarea", { id: "reel-rep-det", rows: "3", maxlength: "500", placeholder: "Quer contar mais? (opcional)" });
      var err = h("p", { class: "error-text", hidden: true });
      var send = h("button", { class: "btn", type: "button" }, "Enviar denúncia");
      send.addEventListener("click", function () {
        send.disabled = true;
        api("/reels/" + reel.id + "/report", { method: "POST", body: { reason: sel.value, details: det.value } })
          .then(function (d) {
            close();
            toast(d.removed
              ? "Denúncia enviada. O vídeo saiu do feed e foi para a moderação."
              : "Denúncia enviada. Obrigado por avisar a moderação.");
            if (onDone && d.removed) onDone();
          })
          .catch(function (e) { err.textContent = e.message; err.hidden = false; send.disabled = false; });
      });
      return h("div", {},
        h("label", { for: "reel-rep-reason" }, "Motivo"), sel,
        h("label", { for: "reel-rep-det" }, "Detalhes"), det, err,
        h("div", { class: "modal-actions" },
          h("button", { class: "btn ghost", type: "button", onclick: close }, "Cancelar"), send));
    });
  }

  function renderReels() {
    view.append(h("h1", { class: "view-title" }, "🎬 Reels"));
    var filter = "";
    var chips = h("div", { class: "reel-chips" });
    var feed = h("div", { class: "reels-feed" });
    var extra = h("div", {});
    view.append(chips, feed, extra);

    function drawChips() {
      chips.replaceChildren();
      [["", "Todos"]].concat(Object.keys(REEL_CATEGORIES).map(function (k) {
        return [k, REEL_CATEGORIES[k]];
      })).forEach(function (pair) {
        chips.append(h("button", {
          class: "chip" + (filter === pair[0] ? " active" : ""), type: "button",
          onclick: function () { filter = pair[0]; drawChips(); load(); }
        }, pair[1]));
      });
    }

    function reelCard(r) {
      var video = h("video", {
        class: "reel-video", src: "/api/reels/" + r.id + "/video",
        loop: true, muted: true, playsinline: true, preload: "metadata"
      });
      video.muted = true;
      var likeBtn = h("button", { class: "reel-act", type: "button" },
        (r.liked ? "❤️ " : "🤍 ") + r.likes);
      likeBtn.addEventListener("click", function () {
        api("/reels/" + r.id + "/like", { method: "POST", body: {} }).then(function (d) {
          r.liked = d.liked; r.likes = d.likes;
          likeBtn.textContent = (d.liked ? "❤️ " : "🤍 ") + d.likes;
        }).catch(function (e) { toast(e.message); });
      });
      var card = h("section", { class: "reel-card" }, video,
        h("div", { class: "reel-overlay" },
          h("div", { class: "reel-author" }, avatar(r.author_name, r.author_username, "avatar-sm", r.author_has_avatar),
            h("a", { href: "#/u/" + r.author_username }, r.author_name + (r.author_is_verified ? " ✔️" : "")),
            h("span", { class: "reel-cat" }, REEL_CATEGORIES[r.category] || r.category),
            viewsBadge(r) ? h("span", { class: "reel-cat" }, "👁 " + r.views) : null),
          r.caption ? h("p", { class: "reel-caption" }, r.caption) : null,
          h("div", { class: "reel-actions" }, likeBtn,
            h("button", { class: "reel-act", type: "button", onclick: function () {
              video.muted = !video.muted;
              toast(video.muted ? "Som desligado" : "Som ligado 🔊");
            } }, "🔊 Som"),
            h("button", { class: "reel-act", type: "button", onclick: function () {
              if (video.requestFullscreen) video.requestFullscreen().catch(function () {});
              else if (video.webkitEnterFullscreen) video.webkitEnterFullscreen();
              video.muted = false;
              video.play().catch(function () {});
            } }, "⛶ Tela cheia"),
            h("button", { class: "reel-act", type: "button", onclick: function () {
              var countEl = h("b", {}, r.comments || 0);
              modal("Comentários", function (close) {
                return h("div", {}, genericComments("reel", r.id, countEl),
                  h("div", { class: "modal-actions" },
                    h("button", { class: "btn ghost", type: "button", onclick: close }, "Fechar")));
              });
            } }, "💬 " + (r.comments || 0)),
            saveShareButtons("reel", r).map(function (b) { b.classList.add("reel-act"); return b; }))),
        postMenu("reel", r, card, { isAuthor: r.mine, canDelete: me.is_admin, overlay: true,
          onReport: function () { reelReportDialog(r, function () { card.remove(); }); } }));
      video.addEventListener("click", function () {
        if (video.paused) video.play().catch(function () {});
        else video.pause();
      });
      observeView(card, "reel", r, r.mine);
      return { el: card, video: video };
    }

    function load() {
      feed.replaceChildren(h("p", { class: "empty" }, "Carregando vídeos…"));
      return api("/reels" + (filter ? "?category=" + filter : "")).then(function (d) {
        feed.replaceChildren();
        if (!d.reels.length) {
          feed.append(h("p", { class: "empty" },
            "Nenhum Reel por aqui ainda. Os vídeos aprovados pela moderação aparecem nesta tela. 🙏"));
        }
        var cards = d.reels.map(reelCard);
        cards.forEach(function (c) { feed.append(c.el); });
        if ("IntersectionObserver" in window) {
          var io = new IntersectionObserver(function (entries) {
            entries.forEach(function (entry) {
              var v = entry.target.querySelector("video");
              if (!v) return;
              if (entry.isIntersecting && entry.intersectionRatio > 0.6) {
                v.play().catch(function () {});
              } else {
                v.pause();
              }
            });
          }, { root: feed, threshold: [0.6] });
          cards.forEach(function (c) { io.observe(c.el); });
        }
        drawExtra(d);
      });
    }

    function drawExtra(d) {
      extra.replaceChildren();
      if (d.posting_blocked) extra.append(h("section", { class: "card" },
        h("p", { class: "muted", style: "margin:0" },
          "🚫 Sua conta está bloqueada de postar fotos e vídeos pela moderação. ",
          "Você continua podendo assistir e comentar.")));
      else if (d.can_post) extra.append(uploadCard(d.trust));
      else extra.append(h("section", { class: "card" },
        h("p", { class: "muted", style: "margin:0" },
          "Por enquanto, só contas comerciais, verificadas ou confiáveis postam Reels. ",
          "Conta confiável é quem já teve 3 posts aprovados. ",
          "Se você tem um ministério, igreja ou negócio e quer divulgar, fale com a moderação do ELO.")));
      var mineBox = h("div", {});
      extra.append(mineBox);
      api("/reels/mine").then(function (m) {
        if (!m.reels.length && !m.trust) return;
        mineBox.append(h("h2", { class: "view-title", style: "font-size:20px" }, "Meus vídeos"));
        if (m.trust) {
          mineBox.append(h("p", { class: "muted", style: "margin:0 0 12px" },
            m.trust.trusted
              ? "✅ Conta confiável: foto e vídeo publicam direto."
              : "⏳ Faltam " + m.trust.missing + " post(s) aprovado(s) (foto ou vídeo) para sua conta publicar direto."));
        }
        m.reels.forEach(function (r) {
          mineBox.append(h("section", { class: "card" },
            h("video", { class: "reel-preview", src: "/api/reels/" + r.id + "/video", controls: true, preload: "metadata" }),
            h("p", { style: "margin:8px 0 0" },
              h("b", {}, REEL_CATEGORIES[r.category] || r.category), " · ",
              r.status === "pending" && r.pending_reason === "reports"
                ? "⚠️ Em revisão por denúncias"
                : (REEL_STATUS[r.status] || r.status),
              r.report_count ? " · " + r.report_count + " denúncia(s)" : "",
              r.views !== undefined ? " · 👁 " + r.views + " view(s)" : ""),
            r.caption ? h("p", { class: "muted", style: "margin:4px 0 0" }, r.caption) : null,
            r.status === "rejected" && r.rejection_reason
              ? h("p", { class: "error-text", style: "margin:4px 0 0" }, "Motivo: " + r.rejection_reason) : null,
            h("div", { class: "profile-actions" },
              h("button", { class: "btn ghost", type: "button", onclick: function () {
                editItemDialog("reel", r, function () { route(); });
              } }, "✏️ Editar"),
              h("button", { class: "btn danger", type: "button", onclick: function (e) {
                deleteItem("reel", r, e.target.closest("section"), e.currentTarget);
              } }, "🗑️ Excluir"))));
        });
      }).catch(function () {});
    }

    function uploadCard(trust) {
      var file = h("input", { type: "file", hidden: true, accept: "video/mp4,video/webm", "aria-label": "Arquivo do vídeo" });
      var chosen = null; // { file, duration } — câmera ou galeria
      var chosenBox = h("div", { class: "media-chosen" });
      function setChosen(f, duration) {
        chosen = f ? { file: f, duration: duration || null } : null;
        chosenBox.replaceChildren();
        if (!f) return;
        chosenBox.append(h("video", { src: URL.createObjectURL(f),
          controls: true, playsinline: true, preload: "metadata" }));
      }
      file.addEventListener("change", function () {
        setChosen(file.files && file.files[0], null);
        file.value = "";
      });
      var pickRow = mediaPickRow([
        { label: "🎥 Gravar vídeo", onclick: function () {
            openCamera("video", { title: "Gravar Reel", maxSeconds: 60 },
              function (f, meta) { setChosen(f, meta && meta.duration); }, file);
          } },
        { label: "🖼️ Escolher da galeria", ghost: true, onclick: function () { file.click(); } }
      ]);
      var cat = h("select", { "aria-label": "Categoria" },
        Object.keys(REEL_CATEGORIES).map(function (k) { return h("option", { value: k }, REEL_CATEGORIES[k]); }));
      var caption = h("input", { type: "text", maxlength: "280", placeholder: "Legenda (opcional)", "aria-label": "Legenda" });
      var err = h("p", { class: "error-text", hidden: true });
      var send = h("button", { class: "btn", type: "button" },
        trust && trust.trusted ? "Publicar vídeo" : "Enviar para aprovação");
      send.addEventListener("click", function () {
        var f = chosen && chosen.file;
        err.hidden = true;
        if (!f) { err.textContent = "Grave um vídeo ou escolha um da galeria."; err.hidden = false; return; }
        if (!/^video\/(mp4|webm)$/.test(f.type)) {
          err.textContent = "Envie um vídeo MP4 ou WebM."; err.hidden = false; return;
        }
        if (f.size > 20 * 1024 * 1024) {
          err.textContent = "Vídeo grande demais (máximo 20 MB)."; err.hidden = false; return;
        }
        // Vídeo gravado aqui dentro já vem com a duração medida e
        // limitada a 60s na gravação (o WebM gravado nem sempre traz
        // duração legível nos metadados).
        if (chosen.duration) { doUpload(chosen.duration); return; }
        var probe = document.createElement("video");
        probe.preload = "metadata";
        var url = URL.createObjectURL(f);
        probe.onloadedmetadata = function () {
          URL.revokeObjectURL(url);
          if (isFinite(probe.duration) && probe.duration > 61) {
            err.textContent = "O vídeo precisa ter no máximo 60 segundos (este tem " +
              Math.round(probe.duration) + "s).";
            err.hidden = false; return;
          }
          doUpload(isFinite(probe.duration) ? probe.duration : 0);
        };
        probe.onerror = function () {
          URL.revokeObjectURL(url);
          err.textContent = "Não consegui ler esse vídeo. Tente outro arquivo.";
          err.hidden = false;
        };
        probe.src = url;
        function doUpload(durationSeconds) {
          send.disabled = true; send.textContent = "Enviando…";
          var qs = "?category=" + encodeURIComponent(cat.value) +
            "&caption=" + encodeURIComponent(caption.value.trim()) +
            "&duration=" + Math.round(durationSeconds || 0);
          fetch("/api/reels" + qs, {
            method: "POST", credentials: "same-origin",
            headers: { "Content-Type": f.type }, body: f
          }).then(function (r) {
            return r.json().catch(function () { return {}; }).then(function (body) {
              if (!r.ok) throw new Error(body.error || "Não foi possível enviar o vídeo.");
              toast(body.reel && body.reel.status === "approved"
                ? "Vídeo publicado! 🎬"
                : "Vídeo enviado! Ele aparece para todos depois da aprovação. 🙏");
              route();
            });
          }).catch(function (e) {
            err.textContent = e.message; err.hidden = false;
            send.disabled = false;
            send.textContent = trust && trust.trusted ? "Publicar vídeo" : "Enviar para aprovação";
          });
        }
      });
      return h("section", { class: "card panel-form" },
        h("h2", { style: "margin:0 0 10px;font:700 17px Manrope,sans-serif;color:#142a43" }, "Postar um Reel"),
        h("p", { class: "muted", style: "margin:0 0 12px" },
          "Vídeo de até 60 segundos e 20 MB (MP4 ou WebM). " +
          (trust && trust.trusted
            ? "Sua conta é confiável: o vídeo publica direto. ✅"
            : "Os 3 primeiros posts (foto ou vídeo) passam pela aprovação da moderação; depois de 3 aprovados, sua conta publica direto." +
              (trust ? " Faltam " + trust.missing + " aprovação(ões)." : ""))),
        h("div", { class: "field" }, h("label", {}, "Vídeo"), pickRow, file, chosenBox),
        h("div", { class: "field" }, h("label", {}, "Categoria"), cat),
        h("div", { class: "field" }, h("label", {}, "Legenda"), caption),
        err, send);
    }

    drawChips();
    return load();
  }

  // ---------- Moderação unificada (foto + vídeo) ----------

  function moderationCard() {
    var box = h("section", { class: "card panel-form" },
      h("h2", { style: "margin:0 0 10px;font:700 17px Manrope,sans-serif;color:#142a43" },
        "🛡️ Moderação — foto e vídeo na mesma fila"));
    var queue = h("div", {});
    box.append(queue);

    function itemCard(it) {
      var isPhoto = it.type === "photo";
      var preview = it.type === "post"
        ? h("p", { class: "post-body moderation-text" }, it.body || it.caption || "")
        : isPhoto
          ? h("img", { class: "photo-img", src: "/api/photos/" + it.id + "/image", alt: "Foto aguardando moderação" })
          : h("video", { class: "reel-preview", src: "/api/reels/" + it.id + "/video", controls: true, preload: "metadata" });
      var reason = it.pending_reason === "reports"
        ? "⚠️ Denunciado (" + it.report_count + " denúncia(s)) — reprovar ou excluir tira a confiança da conta"
        : "🌱 Um dos 3 primeiros (" + it.author_approvals + "/3 aprovados)";
      var card = h("div", { class: "reel-queue-item" }, preview,
        h("p", { style: "margin:8px 0 0" },
          h("b", {}, (it.type === "post" ? "📝 Texto" : isPhoto ? "📷 Foto" : "🎬 Vídeo") + " de " + it.author_name),
          " (@" + it.author_username + ")" +
          (!isPhoto && it.category ? " · " + (REEL_CATEGORIES[it.category] || it.category) : "") +
          " · " + reason +
          (it.author_trusted ? " · ✅ conta confiável" : " · conta ainda não confiável") +
          (it.author_posting_blocked ? " · 🚫 bloqueada de postar" : "") +
          " · 👁 " + (it.views || 0) + " view(s) neste post" +
          " · 👁 " + (it.author_total_views || 0) + " no total da conta"),
        it.caption ? h("p", { class: "muted", style: "margin:4px 0 0" }, it.caption) : null);
      var actions = h("div", { class: "profile-actions" });
      function review(action, label, confirmMsg, reason) {
        if (confirmMsg && !window.confirm(confirmMsg)) return;
        api("/admin/moderation/" + it.type + "/" + it.id + "/review",
          { method: "POST", body: { action: action, reason: reason || null } })
          .then(function () {
            toast(action === "approve" ? "Aprovado e de volta ao feed! 🙏"
              : action === "delete" ? "Excluído definitivamente." : "Reprovado.");
            card.remove();
            if (!queue.children.length) loadQueue();
          }).catch(function (e) { toast(e.message); });
      }
      actions.append(
        h("button", { class: "btn", type: "button", onclick: function () { review("approve"); } },
          "✅ Aprovar / devolver pro feed"),
        h("button", { class: "btn danger", type: "button", onclick: function () {
          review("delete", null, "Excluir definitivamente? O post e o arquivo somem de vez e não dá para desfazer.");
        } }, "🗑️ Excluir definitivo"));
      actions.append(h("button", { class: "btn ghost", type: "button", onclick: function () {
        modal("Recusar post", function (close) {
          var reason = h("textarea", { rows: "3", maxlength: "500",
            placeholder: "Motivo da recusa (o autor vai ver). Ex.: conteúdo fora das diretrizes." });
          var go = h("button", { class: "btn danger", type: "button" }, "Recusar");
          go.addEventListener("click", function () {
            close();
            review("reject", null, null, reason.value.trim());
          });
          return h("div", {},
            h("p", { class: "muted", style: "margin:0 0 10px" },
              it.pending_reason === "reports"
                ? "Este post foi denunciado. Recusar tira a confiança da conta."
                : "O autor recebe aviso com o motivo."),
            h("label", {}, "Motivo"), reason,
            h("div", { class: "modal-actions" },
              h("button", { class: "btn ghost", type: "button", onclick: close }, "Cancelar"), go));
        });
      } }, it.pending_reason === "reports" ? "❌ Recusar (tira a confiança)" : "❌ Recusar"));
      var blockBtn = h("button", { class: "btn ghost", type: "button" },
        it.author_posting_blocked ? "🔓 Desbloquear conta de postar" : "🚫 Bloquear conta de postar");
      blockBtn.addEventListener("click", function () {
        var blocked = !it.author_posting_blocked;
        if (blocked && !window.confirm("Bloquear @" + it.author_username +
          " de postar foto e vídeo? A conta continua assistindo e comentando, e os posts existentes não somem.")) return;
        api("/admin/users/" + it.author_id + "/posting-block",
          { method: "POST", body: { blocked: blocked } })
          .then(function (d) {
            it.author_posting_blocked = d.user.posting_blocked;
            blockBtn.textContent = it.author_posting_blocked
              ? "🔓 Desbloquear conta de postar" : "🚫 Bloquear conta de postar";
            toast(it.author_posting_blocked
              ? "Conta bloqueada de postar foto e vídeo."
              : "Conta liberada para postar de novo.");
          }).catch(function (e) { toast(e.message); });
      });
      actions.append(blockBtn);
      card.append(actions);
      return card;
    }

    function loadQueue() {
      api("/admin/moderation/queue").then(function (d) {
        queue.replaceChildren();
        if (!d.items.length) {
          queue.append(h("p", { class: "muted" }, "Nenhum post aguardando aprovação. Tudo em paz. 🙏"));
          return;
        }
        d.items.forEach(function (it) { queue.append(itemCard(it)); });
      }).catch(function (e) { queue.replaceChildren(h("p", { class: "error-text" }, e.message)); });
    }
    loadQueue();

    // Contas comerciais/verificadas (Reels) e bloqueio de postagem
    var search = h("input", { class: "searchbox", type: "search", placeholder: "Buscar pessoa…", "aria-label": "Buscar pessoa" });
    var results = h("div", {});
    function loadUsers() {
      api("/admin/users/search?q=" + encodeURIComponent(search.value.trim())).then(function (d) {
        results.replaceChildren();
        d.users.forEach(function (u) {
          var com = h("input", { type: "checkbox" }); com.checked = !!u.is_commercial;
          var ver = h("input", { type: "checkbox" }); ver.checked = !!u.is_verified;
          var blk = h("input", { type: "checkbox" }); blk.checked = !!u.posting_blocked;
          function save() {
            api("/admin/users/" + u.id + "/flags", {
              method: "POST",
              body: { is_commercial: com.checked, is_verified: ver.checked, posting_blocked: blk.checked }
            }).then(function () { toast("Conta de @" + u.username + " atualizada."); })
              .catch(function (e) { toast(e.message); });
          }
          com.addEventListener("change", save);
          ver.addEventListener("change", save);
          blk.addEventListener("change", save);
          results.append(h("div", { class: "card person moderation-account" },
            avatar(u.name, u.username, null, u.has_avatar),
            h("div", { class: "person-info" }, h("span", {}, u.name),
              h("span", {}, "@" + u.username +
                (u.reels_trusted ? " · ✅ confiável" : " · " + Math.min(3, u.reels_approval_count || 0) + "/3 aprovados") +
                (u.posting_blocked ? " · 🚫 bloqueada de postar" : "") +
                " · 👁 " + (u.total_views || 0) + " view(s)")),
            h("label", { class: "flag-check" }, com, " Comercial"),
            h("label", { class: "flag-check" }, ver, " Verificada"),
            h("label", { class: "flag-check" }, blk, " Bloquear de postar")));
        });
      }).catch(function () {});
    }
    var timer;
    search.addEventListener("input", function () {
      clearTimeout(timer); timer = setTimeout(loadUsers, 300);
    });
    box.append(
      h("h3", { style: "margin:20px 0 8px;font:700 15px Manrope,sans-serif;color:#142a43" },
        "Contas: comercial, verificada e bloqueio de postagem"),
      h("p", { class: "muted", style: "margin:0 0 10px" },
        "Comercial, verificada ou confiável pode postar Reels (confiável e admin publicam direto). Bloquear de postar impede foto e vídeo novos, sem apagar o que já existe. O 👁 mostra o total de visualizações dos posts da conta (só você, admin, vê)."),
      search, results);
    loadUsers();
    return box;
  }

  // ---------- Fotos ----------

  var PHOTO_STATUS = { pending: "⏳ Pendente de aprovação", approved: "✅ Aprovada", rejected: "❌ Rejeitada" };

  function photoReportDialog(photo, onDone) {
    modal("Denunciar foto", function (close) {
      var sel = h("select", { id: "photo-rep-reason" },
        Object.keys(REASONS).map(function (k) { return h("option", { value: k }, REASONS[k]); }));
      var det = h("textarea", { id: "photo-rep-det", rows: "3", maxlength: "500", placeholder: "Quer contar mais? (opcional)" });
      var err = h("p", { class: "error-text", hidden: true });
      var send = h("button", { class: "btn", type: "button" }, "Enviar denúncia");
      send.addEventListener("click", function () {
        send.disabled = true;
        api("/photos/" + photo.id + "/report", { method: "POST", body: { reason: sel.value, details: det.value } })
          .then(function (d) {
            close();
            toast(d.removed
              ? "Denúncia enviada. A foto saiu do feed e foi para a moderação."
              : "Denúncia enviada. Obrigado por avisar a moderação.");
            if (onDone && d.removed) onDone();
          })
          .catch(function (e) { err.textContent = e.message; err.hidden = false; send.disabled = false; });
      });
      return h("div", {},
        h("label", { for: "photo-rep-reason" }, "Motivo"), sel,
        h("label", { for: "photo-rep-det" }, "Detalhes"), det, err,
        h("div", { class: "modal-actions" },
          h("button", { class: "btn ghost", type: "button", onclick: close }, "Cancelar"), send));
    });
  }

  function renderPhotos() {
    view.append(h("h1", { class: "view-title" }, "📷 Fotos"));
    var feed = h("div", {});
    var extra = h("div", {});
    view.append(feed, extra);

    function uploadCard(d) {
      if (d.posting_blocked) {
        return h("section", { class: "card" },
          h("p", { class: "muted", style: "margin:0" },
            "🚫 Sua conta está bloqueada de postar fotos e vídeos pela moderação. ",
            "Você continua podendo assistir, curtir e comentar."));
      }
      var file = h("input", { type: "file", hidden: true, accept: "image/jpeg,image/png,image/webp", "aria-label": "Arquivo da foto" });
      var caption = h("input", { type: "text", maxlength: "500", placeholder: "Legenda (opcional)", "aria-label": "Legenda" });
      var preview = h("div", { class: "media-chosen" });
      var err = h("p", { class: "error-text", hidden: true });
      var send = h("button", { class: "btn", type: "button" },
        d.trust && d.trust.trusted ? "Publicar foto" : "Enviar para aprovação");
      var prepared = null;
      var pickRow = mediaPickRow([
        { label: "📷 Tirar foto", onclick: function () {
            openCamera("photo", { title: "Tirar foto" },
              function (f) { handleFile(f); }, file);
          } },
        { label: "🖼️ Escolher da galeria", ghost: true, onclick: function () { file.click(); } }
      ]);
      file.addEventListener("change", function () {
        var f = file.files && file.files[0];
        file.value = "";
        if (f) handleFile(f);
      });
      function handleFile(f) {
        prepared = null; preview.replaceChildren(); err.hidden = true;
        if (!f) return;
        if (!/^image\/(jpeg|png|webp)$/.test(f.type)) {
          err.textContent = "Envie uma foto JPG, PNG ou WebP."; err.hidden = false; return;
        }
        var reader = new FileReader();
        reader.onerror = function () {
          err.textContent = "Não consegui ler essa imagem. Tente outra."; err.hidden = false;
        };
        reader.onload = function () {
          var img = new Image();
          img.onerror = reader.onerror;
          img.onload = function () {
            // Reduz para no máximo 1600px no maior lado, JPEG.
            var scale = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
            var canvas = document.createElement("canvas");
            canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
            canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
            canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
            canvas.toBlob(function (blob) {
              if (!blob) { reader.onerror(); return; }
              prepared = blob;
              preview.append(h("img", { class: "photo-img", src: URL.createObjectURL(blob), alt: "Prévia da foto" }));
            }, "image/jpeg", 0.85);
          };
          img.src = reader.result;
        };
        reader.readAsDataURL(f);
      }
      send.addEventListener("click", function () {
        err.hidden = true;
        if (!prepared) { err.textContent = "Tire uma foto ou escolha uma da galeria primeiro."; err.hidden = false; return; }
        if (prepared.size > 5 * 1024 * 1024) {
          err.textContent = "Foto grande demais (máximo 5 MB)."; err.hidden = false; return;
        }
        send.disabled = true; send.textContent = "Enviando…";
        fetch("/api/photos?caption=" + encodeURIComponent(caption.value.trim()), {
          method: "POST", credentials: "same-origin",
          headers: { "Content-Type": "image/jpeg" }, body: prepared
        }).then(function (r) {
          return r.json().catch(function () { return {}; }).then(function (body) {
            if (!r.ok) throw new Error(body.error || "Não foi possível enviar a foto.");
            toast(body.photo && body.photo.status === "approved"
              ? "Foto publicada! 📷"
              : "Foto enviada! Ela aparece para todos depois da aprovação. 🙏");
            route();
          });
        }).catch(function (e) {
          err.textContent = e.message; err.hidden = false;
          send.disabled = false;
          send.textContent = d.trust && d.trust.trusted ? "Publicar foto" : "Enviar para aprovação";
        });
      });
      return h("section", { class: "card panel-form" },
        h("h2", { style: "margin:0 0 10px;font:700 17px Manrope,sans-serif;color:#142a43" }, "Postar uma foto"),
        h("p", { class: "muted", style: "margin:0 0 12px" },
          d.trust && d.trust.trusted
            ? "Sua conta é confiável: a foto publica direto. ✅"
            : "Os 3 primeiros posts (foto ou vídeo) passam pela aprovação da moderação; " +
              "depois de 3 aprovados, sua conta publica direto." +
              (d.trust ? " Faltam " + d.trust.missing + " aprovação(ões)." : "")),
        h("div", { class: "field" }, h("label", {}, "Foto"), pickRow, file),
        preview,
        h("div", { class: "field" }, h("label", {}, "Legenda"), caption),
        err, send);
    }

    function load() {
      feed.replaceChildren(h("p", { class: "empty" }, "Carregando fotos…"));
      return api("/photos").then(function (d) {
        feed.replaceChildren();
        if (!d.photos.length) {
          feed.append(h("p", { class: "empty" },
            "Nenhuma foto por aqui ainda. Que tal postar a primeira? 📷"));
        }
        d.photos.forEach(function (p) { feed.append(photoCard(p)); });
        extra.replaceChildren(uploadCard(d));
        var mineBox = h("div", {});
        extra.append(mineBox);
        api("/photos/mine").then(function (m) {
          if (!m.photos.length) return;
          mineBox.append(h("h2", { class: "view-title", style: "font-size:20px" }, "Minhas fotos"));
          if (m.trust) {
            mineBox.append(h("p", { class: "muted", style: "margin:0 0 12px" },
              m.posting_blocked
                ? "🚫 Conta bloqueada de postar foto e vídeo pela moderação."
                : m.trust.trusted
                  ? "✅ Conta confiável: foto e vídeo publicam direto."
                  : "⏳ Faltam " + m.trust.missing + " post(s) aprovado(s) (foto ou vídeo) para publicar direto."));
          }
          m.photos.forEach(function (p) {
            mineBox.append(h("section", { class: "card" },
              h("img", { class: "photo-img", src: "/api/photos/" + p.id + "/image", alt: p.caption || "Minha foto", loading: "lazy" }),
              h("p", { style: "margin:8px 0 0" },
                p.status === "pending" && p.pending_reason === "reports"
                  ? "⚠️ Em revisão por denúncias"
                  : (PHOTO_STATUS[p.status] || p.status),
                p.report_count ? " · " + p.report_count + " denúncia(s)" : "",
                p.views !== undefined ? " · 👁 " + p.views + " view(s)" : ""),
              p.caption ? h("p", { class: "muted", style: "margin:4px 0 0" }, p.caption) : null,
              p.status === "rejected" && p.rejection_reason
                ? h("p", { class: "error-text", style: "margin:4px 0 0" }, "Motivo: " + p.rejection_reason) : null,
              h("div", { class: "profile-actions" },
                h("button", { class: "btn ghost", type: "button", onclick: function () {
                  editItemDialog("photo", p, function () { route(); });
                } }, "✏️ Editar"),
                h("button", { class: "btn danger", type: "button", onclick: function (e) {
                  deleteItem("photo", p, e.target.closest("section"), e.currentTarget);
                } }, "🗑️ Excluir"))));
          });
        }).catch(function () {});
      });
    }
    return load();
  }


  function renderPeople() {
    var results = h("div", {});
    var search = h("input", { class: "searchbox", type: "search", placeholder: "Buscar por nome, usuário, cidade ou igreja…", "aria-label": "Buscar pessoas" });
    var timer;
    function load() {
      var q = search.value.trim();
      return api("/users?q=" + encodeURIComponent(q)).then(function (d) {
        results.replaceChildren();
        if (!d.users.length) results.append(h("p", { class: "empty" }, q ? "Ninguém encontrado com essa busca." : "Você é a primeira pessoa por aqui! Convide amigos da igreja."));
        else if (!q) results.append(h("p", { class: "muted", style: "margin:0 0 10px;font-size:14px" }, "Quem entrou há pouco tempo:"));
        d.users.forEach(function (u) {
          results.append(h("div", { class: "card person" }, avatar(u.name, u.username, null, u.has_avatar),
            h("div", { class: "person-info" }, h("a", { href: "#/u/" + u.username }, u.name),
              h("span", {}, "@" + u.username + (u.follows_me ? " · segue você" : "")),
              place(u) ? h("span", {}, place(u)) : null),
            followButton(u)));
        });
      }).catch(function (e) { results.replaceChildren(h("p", { class: "error-text" }, e.message)); });
    }
    search.addEventListener("input", function () { clearTimeout(timer); timer = setTimeout(load, 300); });
    view.append(h("h1", { class: "view-title" }, "Pessoas"), search, results);
    return load();
  }

  function renderProfile(username) {
    return api("/users/" + encodeURIComponent(username)).then(function (d) {
      var u = d.user;
      var followersEl = h("b", {}, u.followers);
      var actions = h("div", { class: "profile-actions" });
      if (u.is_me) {
        actions.append(h("a", { class: "btn ghost", href: "#/conta", style: "display:inline-flex;align-items:center" }, "Editar perfil"));
      } else if (u.is_blocked) {
        actions.append(h("button", { class: "btn ghost", type: "button", onclick: function () {
          api("/users/" + u.username + "/block", { method: "DELETE" }).then(function () {
            toast("Pessoa desbloqueada."); route();
          }).catch(function (e) { toast(e.message); });
        } }, "Desbloquear"));
      } else {
        actions.append(followButton(u, function () {
          followersEl.textContent = Number(followersEl.textContent) + (u.is_following ? 1 : -1);
          setTimeout(route, 350);
        }));
        if (u.can_message) {
          actions.append(h("a", { class: "btn", href: "#/mensagens/" + u.username, style: "display:inline-flex;align-items:center" }, "💬 Mensagem"));
          if (u.is_following && u.follows_me) {
            actions.append(h("button", { class: "btn ghost", type: "button", onclick: function () {
              startCall({ name: u.name, username: u.username, has_avatar: u.has_avatar });
            } }, "📹 Videochamada"));
          }
        }
        var muteBtn = h("button", { class: "btn ghost", type: "button" },
          u.is_muted ? "🔊 Dessilenciar" : "🔇 Silenciar");
        muteBtn.addEventListener("click", function () {
          muteBtn.disabled = true;
          api("/users/" + u.username + "/mute", { method: u.is_muted ? "DELETE" : "POST", body: {} })
            .then(function (d) {
              u.is_muted = d.is_muted;
              muteBtn.textContent = u.is_muted ? "🔊 Dessilenciar" : "🔇 Silenciar";
              toast(u.is_muted
                ? "Silenciado. Você não verá mais os posts de " + u.name + " no feed."
                : "Dessilenciado. Os posts de " + u.name + " voltam ao seu feed.");
            }).catch(function (e) { toast(e.message); })
            .then(function () { muteBtn.disabled = false; });
        });
        actions.append(muteBtn);
        actions.append(h("button", { class: "btn ghost", type: "button", onclick: function () {
          reportDialog("user", u.id);
        } }, "Denunciar"));
        actions.append(h("button", { class: "btn danger", type: "button", onclick: function () {
          if (!window.confirm("Bloquear " + u.name + "? Vocês deixarão de ver um ao outro e não poderão trocar mensagens.")) return;
          api("/users/" + u.username + "/block", { method: "POST" }).then(function () {
            toast("Pessoa bloqueada."); window.location.hash = "#/pessoas";
          }).catch(function (e) { toast(e.message); });
        } }, "Bloquear"));
      }
      view.append(h("div", { class: "card profile-head" },
        u.has_cover ? h("img", { class: "profile-cover",
          src: "/api/users/" + encodeURIComponent(u.username) + "/cover" +
            (u.is_me && coverVersion ? "?v=" + coverVersion : ""),
          alt: "Capa de " + u.name }) : null,
        h("div", { class: "profile-top" }, avatar(u.name, u.username, "avatar-lg", u.has_avatar),
          h("div", {}, h("h1", {}, u.name), h("span", { class: "muted" }, "@" + u.username))),
        u.bio ? h("p", { class: "profile-bio" }, u.bio) : null,
        place(u) ? h("p", { class: "profile-facts" }, place(u)) : null,
        h("div", { class: "stats" },
          h("button", { class: "stat", type: "button",
              "aria-label": "Ver publicações de " + u.name,
              onclick: function () {
                var feed = document.getElementById("profile-posts");
                if (feed) feed.scrollIntoView({ behavior: "smooth", block: "start" });
              } }, h("b", {}, u.posts), "publicações"),
          h("button", { class: "stat", type: "button",
              "aria-label": "Ver quem segue " + u.name,
              onclick: function () { showFollowList(u, "followers"); } },
            followersEl, "seguidores"),
          h("button", { class: "stat", type: "button",
              "aria-label": "Ver quem " + u.name + " segue",
              onclick: function () { showFollowList(u, "following"); } },
            h("b", {}, u.following), "seguindo"),
          u.total_views !== undefined
            ? h("span", { class: "stat views-stat",
                title: "Visualizações dos posts (pessoas únicas) — só você e a moderação veem" },
                h("b", {}, "👁 " + u.total_views), "visualizações")
            : null),
        actions));
      if (u.is_blocked) {
        view.append(h("p", { class: "empty" }, "Você bloqueou esta pessoa. Desbloqueie para ver o perfil novamente."));
      } else {
        var profileFeed = unifiedFeed({ author: u.username }, u.is_me ? "Você ainda não publicou nada." : "Nenhuma publicação ainda.");
        profileFeed.el.id = "profile-posts";
        view.append(profileFeed.el);
      }
    });
  }

  // Tela própria de moderação (só admin): a fila única mora SÓ aqui
  // (botão Moderação em Minha conta). Fotos e Reels são só para ver
  // e postar, sem painel de moderação dentro das abas.
  function renderModeration() {
    view.append(h("h1", { class: "view-title" }, "🛡️ Moderação"));
    if (!me.is_admin) {
      view.append(h("p", { class: "empty" },
        "Esta tela é só para a conta administradora do ELO."));
      return Promise.resolve();
    }
    view.append(h("p", { class: "muted", style: "margin:0 0 12px" },
      "Texto, foto e vídeo aguardando aprovação ficam aqui, na mesma fila. ",
      "Aprove para devolver ao feed, exclua definitivamente ou bloqueie a conta de postar. ",
      "O 👁 mostra as visualizações de cada post e o total da conta (só você vê)."));
    view.append(moderationCard());
    return Promise.resolve();
  }

  function renderAccount() {
    var errBox = h("p", { class: "error-text", hidden: true });
    var f = {};
    function field(id, label, el) { f[id] = el; return h("div", { class: "field" }, h("label", { for: id }, label), el, h("p", { class: "error-text", "data-err": id, hidden: true })); }

    var bio = h("textarea", { id: "bio", rows: "3", maxlength: "280" }); bio.value = me.bio || "";
    var counter = h("div", { class: "counter" }, (me.bio || "").length + "/280");
    bio.addEventListener("input", function () { counter.textContent = bio.value.length + "/280"; });
    var state = h("select", { id: "state" }, h("option", { value: "" }, "—"), UFS.map(function (u) { return h("option", { value: u }, u); }));
    state.value = me.state || "";
    var name = h("input", { id: "name", type: "text", maxlength: "80", value: me.name });
    var city = h("input", { id: "city", type: "text", maxlength: "100", value: me.city || "" });
    var church = h("input", { id: "church_name", type: "text", maxlength: "160", value: me.church_name || "" });

    var save = h("button", { class: "submit small", type: "submit" }, "Salvar alterações");
    var form = h("form", { class: "card panel-form", novalidate: true },
      h("h2", { style: "margin:0 0 14px;font:700 17px Manrope,sans-serif;color:#142a43" }, "Meu perfil"),
      field("name", "Nome", name),
      h("div", { class: "field" }, h("label", { for: "bio" }, "Sobre você"), bio, counter, h("p", { class: "error-text", "data-err": "bio", hidden: true })),
      h("div", { class: "field row-2" }, h("div", {}, h("label", { for: "city" }, "Cidade"), city), h("div", {}, h("label", { for: "state" }, "UF"), state)),
      field("church_name", "Sua igreja", church), errBox, save);
    f.bio = bio; f.state = state; f.city = city;

    form.addEventListener("submit", function (e) {
      e.preventDefault();
      form.querySelectorAll("[data-err]").forEach(function (p) { p.hidden = true; });
      errBox.hidden = true; save.disabled = true;
      api("/me", { method: "PATCH", body: { name: name.value, bio: bio.value, city: city.value, state: state.value, church_name: church.value } })
        .then(function (d) { me = d.user; toast("Perfil atualizado."); })
        .catch(function (err) {
          var shown = false;
          Object.keys(err.fields || {}).forEach(function (k) {
            var p = form.querySelector('[data-err="' + k + '"]');
            if (p) { p.textContent = err.fields[k]; p.hidden = false; shown = true; }
          });
          if (!shown) { errBox.textContent = err.message; errBox.hidden = false; }
        }).then(function () { save.disabled = false; });
    });

    var delBtn = h("button", { class: "btn danger", type: "button", onclick: function () {
      modal("Excluir minha conta", function (close) {
        var pw = h("input", { id: "del-pw", type: "password", autocomplete: "current-password" });
        var err = h("p", { class: "error-text", hidden: true });
        var go = h("button", { class: "btn danger", type: "button" }, "Excluir definitivamente");
        go.addEventListener("click", function () {
          go.disabled = true; err.hidden = true;
          api("/me", { method: "DELETE", body: { password: pw.value } })
            .then(function () { window.location.replace("/"); })
            .catch(function (e) { err.textContent = e.message; err.hidden = false; go.disabled = false; });
        });
        return h("div", {},
          h("p", { style: "margin:0;line-height:1.6;color:#657487" }, "Seu perfil, publicações e comentários serão apagados para sempre. Isso não pode ser desfeito."),
          h("label", { for: "del-pw" }, "Confirme sua senha"), pw, err,
          h("div", { class: "modal-actions" }, h("button", { class: "btn ghost", type: "button", onclick: close }, "Cancelar"), go));
      });
    } }, "Excluir minha conta");

    // ----- foto de perfil -----
    var previewWrap = h("span", {});
    var removeBtn = h("button", { class: "btn ghost", type: "button" }, "Remover foto");
    var fileInput = h("input", { type: "file", accept: "image/*", hidden: true, "aria-label": "Escolher foto de perfil" });
    var camBtn = h("button", { class: "btn", type: "button" }, "📷 Tirar foto");
    var changeBtn = h("button", { class: "btn ghost", type: "button" }, "🖼️ Escolher da galeria");
    camBtn.addEventListener("click", function () {
      openCamera("photo", { title: "Tirar foto de perfil", facing: "user" },
        function (f) { handleAvatarFile(f); }, fileInput);
    });
    function drawPreview() {
      previewWrap.replaceChildren(avatar(me.name, me.username, "avatar-lg", me.has_avatar));
      removeBtn.hidden = !me.has_avatar;
    }
    changeBtn.addEventListener("click", function () { fileInput.click(); });
    removeBtn.addEventListener("click", function () {
      removeBtn.disabled = true;
      api("/me/avatar", { method: "DELETE" }).then(function () {
        me.has_avatar = false; avatarVersion = Date.now(); drawPreview();
        toast("Foto removida. Voltou a inicial colorida.");
      }).catch(function (e) { toast(e.message); })
        .then(function () { removeBtn.disabled = false; });
    });
    fileInput.addEventListener("change", function () {
      var file = fileInput.files && fileInput.files[0];
      if (file) handleAvatarFile(file);
    });
    function handleAvatarFile(file) {
      if (!file) return;
      if (!/^image\//.test(file.type)) { toast("Escolha um arquivo de imagem."); fileInput.value = ""; return; }
      if (file.size > 15 * 1024 * 1024) { toast("Imagem grande demais. Escolha uma menor."); fileInput.value = ""; return; }
      changeBtn.disabled = true; camBtn.disabled = true;
      toast("Enviando a foto…");
      // Lê o arquivo como data URL (FileReader): funciona no Android e
      // não depende de URL blob. Só limpa o input depois de ler, porque
      // limpar antes pode invalidar o arquivo escolhido em alguns
      // navegadores.
      var reader = new FileReader();
      reader.onerror = function () {
        fileInput.value = "";
        toast("Não consegui ler essa imagem. Tente outra.");
        changeBtn.disabled = false; camBtn.disabled = false; drawPreview();
      };
      reader.onload = function () {
        fileInput.value = "";
        var img = new Image();
        img.onload = function () {
          // Recorta um quadrado do centro e reduz para no máximo 512x512.
          var side = Math.min(img.naturalWidth, img.naturalHeight);
          var size = Math.min(512, side);
          var canvas = document.createElement("canvas");
          canvas.width = size; canvas.height = size;
          canvas.getContext("2d").drawImage(img,
            (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side,
            0, 0, size, size);
          var dataUrl = canvas.toDataURL("image/jpeg", 0.85);
          api("/me/avatar", { method: "PUT", body: { avatar: dataUrl } }).then(function () {
            me.has_avatar = true; avatarVersion = Date.now(); drawPreview();
            toast("Foto de perfil atualizada! 📸");
          }).catch(function (e) { toast(e.message); drawPreview(); })
            .then(function () { changeBtn.disabled = false; camBtn.disabled = false; });
        };
        img.onerror = function () {
          toast("Não consegui ler essa imagem. Tente outra.");
          changeBtn.disabled = false; camBtn.disabled = false; drawPreview();
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    }
    drawPreview();
    var photoCard = h("section", { class: "card photo-card" },
      previewWrap,
      h("div", { style: "flex:1;min-width:0" },
        h("h2", { style: "margin:0 0 4px;font:700 17px Manrope,sans-serif;color:#142a43" }, "Foto de perfil"),
        h("p", { class: "muted", style: "margin:0;font-size:14px;line-height:1.55" },
          "Aparece para a comunidade nas suas publicações, comentários e perfil."),
        h("div", { class: "media-pick" }, camBtn, changeBtn),
        h("div", { class: "profile-actions" }, removeBtn, fileInput)));

    // Botão de moderação: só para a conta administradora, com o
    // número de itens pendentes (foto + vídeo) ao lado.
    var moderationEntry = null;
    if (me.is_admin) {
      var pendingBadge = h("span", { class: "badge moderation-badge", hidden: true });
      moderationEntry = h("section", { class: "card moderation-entry" },
        h("h2", { style: "margin:0 0 4px;font:700 17px Manrope,sans-serif;color:#142a43" },
          "🛡️ Moderação"),
        h("p", { class: "muted", style: "margin:0 0 12px;font-size:14px;line-height:1.55" },
          "Sua conta é a administradora do ELO. Aprove, exclua ou bloqueie fotos e vídeos na fila única."),
        h("a", { class: "btn moderation-btn", href: "#/moderacao" },
          "🛡️ Moderação", pendingBadge));
      api("/admin/moderation/count").then(function (d) {
        if (d.pending > 0) {
          pendingBadge.textContent = d.pending;
          pendingBadge.hidden = false;
        }
      }).catch(function () {});
    }


    // ----- foto de capa -----
    var coverPreview = h("div", {});
    var coverFile = h("input", { type: "file", accept: "image/*", hidden: true, "aria-label": "Escolher foto de capa" });
    var coverCam = h("button", { class: "btn", type: "button" }, "📷 Tirar foto");
    var coverChange = h("button", { class: "btn ghost", type: "button" }, "🖼️ Escolher da galeria");
    coverCam.addEventListener("click", function () {
      openCamera("photo", { title: "Tirar foto de capa" },
        function (f) { handleCoverFile(f); }, coverFile);
    });
    var coverRemove = h("button", { class: "btn ghost", type: "button" }, "Remover capa");
    function drawCover() {
      coverPreview.replaceChildren(me.has_cover
        ? h("img", { class: "profile-cover", alt: "Minha capa",
            src: "/api/users/" + encodeURIComponent(me.username) + "/cover" +
              (coverVersion ? "?v=" + coverVersion : "") })
        : h("p", { class: "muted", style: "margin:0" }, "Sem capa ainda. Uma foto larga fica bonita no perfil."));
      coverRemove.hidden = !me.has_cover;
    }
    coverChange.addEventListener("click", function () { coverFile.click(); });
    coverRemove.addEventListener("click", function () {
      coverRemove.disabled = true;
      api("/me/cover", { method: "DELETE" }).then(function () {
        me.has_cover = false; coverVersion = Date.now(); drawCover(); toast("Capa removida.");
      }).catch(function (e) { toast(e.message); })
        .then(function () { coverRemove.disabled = false; });
    });
    coverFile.addEventListener("change", function () {
      var file = coverFile.files && coverFile.files[0];
      if (file) handleCoverFile(file);
    });
    function handleCoverFile(file) {
      if (!file) return;
      if (!/^image\//.test(file.type)) { toast("Escolha um arquivo de imagem."); coverFile.value = ""; return; }
      if (file.size > 15 * 1024 * 1024) { toast("Imagem grande demais. Escolha uma menor."); coverFile.value = ""; return; }
      coverChange.disabled = true; coverCam.disabled = true; toast("Enviando a capa…");
      var reader = new FileReader();
      reader.onerror = function () {
        coverFile.value = ""; toast("Não consegui ler essa imagem. Tente outra.");
        coverChange.disabled = false; coverCam.disabled = false; drawCover();
      };
      reader.onload = function () {
        coverFile.value = "";
        var img = new Image();
        img.onerror = reader.onerror;
        img.onload = function () {
          // Recorte largo (proporção de capa) do centro, máx. 1600x600.
          var targetRatio = 1600 / 600;
          var sw = img.naturalWidth, sh = img.naturalHeight;
          if (sw / sh > targetRatio) sw = Math.round(sh * targetRatio);
          else sh = Math.round(sw / targetRatio);
          var scale = Math.min(1, 1600 / sw);
          var canvas = document.createElement("canvas");
          canvas.width = Math.max(1, Math.round(sw * scale));
          canvas.height = Math.max(1, Math.round(sh * scale));
          canvas.getContext("2d").drawImage(img,
            (img.naturalWidth - sw) / 2, (img.naturalHeight - sh) / 2, sw, sh,
            0, 0, canvas.width, canvas.height);
          api("/me/cover", { method: "PUT", body: { cover: canvas.toDataURL("image/jpeg", 0.85) } })
            .then(function () {
              me.has_cover = true; coverVersion = Date.now(); drawCover();
              toast("Capa atualizada! 🖼️");
            }).catch(function (e) { toast(e.message); drawCover(); })
            .then(function () { coverChange.disabled = false; coverCam.disabled = false; });
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    }
    drawCover();
    var coverCard = h("section", { class: "card" },
      h("h2", { style: "margin:0 0 10px;font:700 17px Manrope,sans-serif;color:#142a43" }, "Foto de capa"),
      coverPreview,
      h("div", { class: "media-pick" }, coverCam, coverChange),
      h("div", { class: "profile-actions" }, coverRemove, coverFile));

    // ----- trocar senha -----
    var pwCurrent = h("input", { type: "password", autocomplete: "current-password", "aria-label": "Senha atual" });
    var pwNew = h("input", { type: "password", autocomplete: "new-password", "aria-label": "Nova senha" });
    var pwErr = h("p", { class: "error-text", hidden: true });
    var pwBtn = h("button", { class: "btn", type: "button" }, "Trocar senha");
    pwBtn.addEventListener("click", function () {
      pwErr.hidden = true; pwBtn.disabled = true;
      api("/me/password", { method: "POST", body: {
        current_password: pwCurrent.value, new_password: pwNew.value } })
        .then(function () {
          pwCurrent.value = ""; pwNew.value = "";
          toast("Senha trocada. 🔐");
        }).catch(function (e) { pwErr.textContent = e.message; pwErr.hidden = false; })
        .then(function () { pwBtn.disabled = false; });
    });
    var passwordCard = h("section", { class: "card panel-form" },
      h("h2", { style: "margin:0 0 10px;font:700 17px Manrope,sans-serif;color:#142a43" }, "Trocar senha"),
      h("div", { class: "field" }, h("label", {}, "Senha atual"), pwCurrent),
      h("div", { class: "field" }, h("label", {}, "Nova senha (mínimo 8 caracteres)"), pwNew),
      pwErr, pwBtn);

    // ----- salvos e silenciados -----
    var mutesBox = h("div", {});
    var socialCard = h("section", { class: "card" },
      h("h2", { style: "margin:0 0 10px;font:700 17px Manrope,sans-serif;color:#142a43" }, "Meus salvos e silenciados"),
      h("div", { class: "profile-actions" },
        h("a", { class: "btn", href: "#/salvos", style: "display:inline-flex;align-items:center" }, "🔖 Ver posts salvos"),
        h("a", { class: "btn ghost", href: "#/buscar", style: "display:inline-flex;align-items:center" }, "🔎 Buscar")),
      mutesBox);
    api("/me/mutes").then(function (d) {
      if (!d.users.length) {
        mutesBox.append(h("p", { class: "muted", style: "margin:10px 0 0" },
          "Ninguém silenciado. Silenciar esconde os posts da pessoa do seu feed, sem bloquear."));
        return;
      }
      mutesBox.append(h("p", { class: "muted", style: "margin:10px 0" }, "Pessoas silenciadas:"));
      d.users.forEach(function (u) {
        var row = h("div", { class: "card person" },
          avatar(u.name, u.username, null, u.has_avatar),
          h("div", { class: "person-info" },
            h("a", { href: "#/u/" + u.username }, u.name),
            h("span", {}, "@" + u.username)),
          h("button", { class: "btn ghost", type: "button", onclick: function () {
            api("/users/" + u.username + "/mute", { method: "DELETE" }).then(function () {
              row.remove(); toast(u.name + " dessilenciado(a).");
            }).catch(function (e) { toast(e.message); });
          } }, "Dessilenciar"));
        mutesBox.append(row);
      });
    }).catch(function () {});

    var viewsCard = h("section", { class: "card" },
      h("h2", { style: "margin:0 0 4px;font:700 17px Manrope,sans-serif;color:#142a43" },
        "👁 Visualizações dos meus posts"),
      h("p", { class: "muted", style: "margin:0;font-size:14px;line-height:1.55" },
        "Suas publicações já foram vistas por ", h("b", {}, String(me.total_views || 0)),
        " pessoa(s) no total (cada pessoa conta uma vez por post; a sua própria view não conta). ",
        "Só você e a moderação veem esse número — ele aparece com um olhinho em cada post seu."));
    view.append(h("h1", { class: "view-title" }, "Minha conta"), moderationEntry, viewsCard, coverCard, photoCard, form, socialCard, passwordCard,
      h("section", { class: "card danger-zone" }, h("h2", {}, "Excluir conta"),
        h("p", {}, "Você pode apagar sua conta e todos os seus dados a qualquer momento."), delBtn),
      h("p", { class: "muted", style: "font-size:13px;text-align:center" },
        h("a", { href: "/termos.html", target: "_blank", rel: "noopener" }, "Termos de Uso"), " · ",
        h("a", { href: "/privacidade.html", target: "_blank", rel: "noopener" }, "Política de Privacidade"), " · ",
        h("a", { href: "/diretrizes.html", target: "_blank", rel: "noopener" }, "Diretrizes da Comunidade")));
    return Promise.resolve();
  }

  // ---------- videochamada 1:1 (WebRTC) ----------
  // O áudio/vídeo vai direto de um aparelho para o outro; o servidor só
  // repassa os recados de conexão (offer/answer/ICE) por polling.
  // Sem gravação e sem chamada em grupo.

  var call = null; // chamada atual ou tocando
  var lastSignalId = null;

  function sendSignal(toUsername, type, payload) {
    return api("/calls/signal", {
      method: "POST",
      body: { to_username: toUsername, type: type, payload: payload || null }
    });
  }

  function mediaErrorMessage(e) {
    if (e && (e.name === "NotAllowedError" || e.name === "SecurityError")) {
      return "Você não permitiu a câmera/microfone. Permita o acesso nas configurações do navegador e tente de novo.";
    }
    if (e && (e.name === "NotFoundError" || e.name === "OverconstrainedError")) {
      return "Não encontrei câmera ou microfone neste aparelho.";
    }
    return "Não consegui acessar a câmera/microfone.";
  }

  function getMedia() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      return Promise.reject(new Error("Este navegador não suporta videochamada."));
    }
    return navigator.mediaDevices.getUserMedia({ video: true, audio: true });
  }

  function buildCallOverlay(peer, statusText) {
    var status = h("p", { class: "call-status" }, statusText);
    var remoteVideo = h("video", { class: "call-remote", autoplay: true, playsinline: true });
    var localVideo = h("video", { class: "call-local", autoplay: true, playsinline: true, muted: true });
    var waiting = h("div", { class: "call-waiting" },
      avatar(peer.name, peer.username, "avatar-lg", peer.has_avatar),
      h("h2", {}, peer.name), status);
    var muteBtn = h("button", { class: "call-btn", type: "button" }, "🎤 Silenciar");
    var camBtn = h("button", { class: "call-btn", type: "button" }, "📷 Câmera");
    var hangBtn = h("button", { class: "call-btn hangup", type: "button" }, "📞 Desligar");
    var overlay = h("div", { class: "call-overlay", role: "dialog", "aria-label": "Videochamada com " + peer.name },
      remoteVideo, waiting, localVideo,
      h("div", { class: "call-controls" }, muteBtn, camBtn, hangBtn));
    document.body.append(overlay);
    return {
      overlay: overlay, status: status, remoteVideo: remoteVideo,
      localVideo: localVideo, waiting: waiting,
      muteBtn: muteBtn, camBtn: camBtn, hangBtn: hangBtn
    };
  }

  function wireCallControls(c) {
    var ui = c.ui;
    ui.hangBtn.addEventListener("click", function () { endCall(true, "Chamada encerrada."); });
    ui.muteBtn.addEventListener("click", function () {
      if (!c.localStream) return;
      var track = c.localStream.getAudioTracks()[0];
      if (!track) return;
      track.enabled = !track.enabled;
      ui.muteBtn.textContent = track.enabled ? "🎤 Silenciar" : "🔇 Ativar som";
      ui.muteBtn.classList.toggle("off", !track.enabled);
    });
    ui.camBtn.addEventListener("click", function () {
      if (!c.localStream) return;
      var track = c.localStream.getVideoTracks()[0];
      if (!track) return;
      track.enabled = !track.enabled;
      ui.camBtn.textContent = track.enabled ? "📷 Câmera" : "🚫 Câmera desligada";
      ui.camBtn.classList.toggle("off", !track.enabled);
    });
  }

  function createPeerConnection(c) {
    var pc = new RTCPeerConnection({
      iceServers: [{ urls: "stun:stun.l.google.com:19302" }]
    });
    c.pc = pc;
    c.localStream.getTracks().forEach(function (track) { pc.addTrack(track, c.localStream); });
    pc.onicecandidate = function (event) {
      if (event.candidate && call === c) {
        sendSignal(c.peer.username, "ice", { candidate: event.candidate.toJSON() })
          .catch(function () {});
      }
    };
    pc.ontrack = function (event) {
      if (event.streams && event.streams[0]) {
        c.ui.remoteVideo.srcObject = event.streams[0];
        c.ui.waiting.hidden = true;
      }
    };
    pc.onconnectionstatechange = function () {
      if (call !== c) return;
      if (pc.connectionState === "connected") {
        c.state = "connected";
        clearTimeout(c.ringTimer);
        c.ui.status.textContent = "Conectado";
        c.ui.waiting.hidden = true;
      } else if (pc.connectionState === "failed") {
        endCall(true, "Não consegui conectar a chamada nesta rede. Tentem de novo, de preferência no Wi-Fi.");
      } else if (pc.connectionState === "disconnected") {
        c.ui.status.textContent = "Conexão instável…";
      }
    };
    return pc;
  }

  function flushIce(c) {
    var queue = c.pendingIce.splice(0);
    queue.forEach(function (candidate) {
      c.pc.addIceCandidate(candidate).catch(function () {});
    });
  }

  function endCall(notifyPeer, message) {
    var c = call;
    if (!c) return;
    call = null;
    clearTimeout(c.ringTimer);
    if (notifyPeer) {
      var type = c.state === "ringing-in" ? "reject" : "hangup";
      sendSignal(c.peer.username, type, null).catch(function () {});
    }
    if (c.localStream) c.localStream.getTracks().forEach(function (t) { t.stop(); });
    if (c.pc) { try { c.pc.close(); } catch (e) {} }
    if (c.ui && c.ui.overlay) c.ui.overlay.remove();
    if (c.incomingEl) c.incomingEl.remove();
    if (message) toast(message);
  }

  function startCall(peer) {
    if (call) { toast("Você já está em uma chamada."); return; }
    if (!window.RTCPeerConnection) { toast("Este navegador não suporta videochamada."); return; }
    var c = {
      peer: peer, role: "caller", state: "calling",
      pc: null, localStream: null, pendingIce: [], ui: null, ringTimer: null
    };
    call = c;
    c.ui = buildCallOverlay(peer, "Chamando…");
    wireCallControls(c);
    getMedia().then(function (stream) {
      if (call !== c) { stream.getTracks().forEach(function (t) { t.stop(); }); return; }
      c.localStream = stream;
      c.ui.localVideo.srcObject = stream;
      var pc = createPeerConnection(c);
      return pc.createOffer().then(function (offer) {
        return pc.setLocalDescription(offer).then(function () {
          return sendSignal(peer.username, "offer", { sdp: pc.localDescription.toJSON() });
        });
      });
    }).then(function () {
      if (call !== c) return;
      c.ringTimer = setTimeout(function () {
        endCall(true, peer.name + " não atendeu.");
      }, 45000);
    }).catch(function (e) {
      if (call === c) endCall(false, e.status ? e.message : mediaErrorMessage(e));
    });
  }

  function showIncoming(signal) {
    var peer = {
      name: signal.from_name, username: signal.from_username,
      has_avatar: signal.from_has_avatar
    };
    var c = {
      peer: peer, role: "callee", state: "ringing-in",
      pc: null, localStream: null, pendingIce: [], ui: null,
      ringTimer: null, offer: signal.payload && signal.payload.sdp,
      incomingEl: null
    };
    call = c;
    var acceptBtn = h("button", { class: "btn call-accept", type: "button" }, "📹 Aceitar");
    var rejectBtn = h("button", { class: "btn danger", type: "button" }, "Recusar");
    c.incomingEl = h("div", { class: "incoming-call", role: "alertdialog", "aria-label": peer.name + " está ligando" },
      avatar(peer.name, peer.username, null, peer.has_avatar),
      h("div", { style: "flex:1;min-width:0" },
        h("b", {}, peer.name),
        h("span", {}, "está ligando por vídeo…")),
      acceptBtn, rejectBtn);
    document.body.append(c.incomingEl);
    if (navigator.vibrate) navigator.vibrate([200, 100, 200]);

    c.ringTimer = setTimeout(function () {
      endCall(true, "Chamada perdida de " + peer.name + ".");
    }, 45000);

    rejectBtn.addEventListener("click", function () { endCall(true, null); });
    acceptBtn.addEventListener("click", function () {
      acceptBtn.disabled = true;
      clearTimeout(c.ringTimer);
      c.state = "connecting";
      c.incomingEl.remove();
      c.incomingEl = null;
      c.ui = buildCallOverlay(peer, "Conectando…");
      wireCallControls(c);
      getMedia().then(function (stream) {
        if (call !== c) { stream.getTracks().forEach(function (t) { t.stop(); }); return; }
        c.localStream = stream;
        c.ui.localVideo.srcObject = stream;
        var pc = createPeerConnection(c);
        return pc.setRemoteDescription(c.offer).then(function () {
          flushIce(c);
          return pc.createAnswer();
        }).then(function (answer) {
          return pc.setLocalDescription(answer);
        }).then(function () {
          return sendSignal(peer.username, "answer", { sdp: pc.localDescription.toJSON() });
        });
      }).then(function () {
        if (call !== c) return;
        c.ringTimer = setTimeout(function () {
          if (c.state !== "connected") {
            endCall(true, "Não consegui conectar a chamada nesta rede.");
          }
        }, 45000);
      }).catch(function (e) {
        if (call === c) endCall(true, e.status ? e.message : mediaErrorMessage(e));
      });
    });
  }

  function handleSignal(signal) {
    if (signal.type === "offer") {
      if (call) {
        // Já em chamada (ou tocando): recusa automaticamente.
        sendSignal(signal.from_username, "reject", null).catch(function () {});
        return;
      }
      showIncoming(signal);
      return;
    }
    if (!call || signal.from_username !== call.peer.username) return;
    if (signal.type === "answer" && call.role === "caller" && call.pc) {
      call.state = "connecting";
      call.ui.status.textContent = "Conectando…";
      call.pc.setRemoteDescription(signal.payload.sdp).then(function () {
        flushIce(call);
      }).catch(function () {
        endCall(true, "Não consegui conectar a chamada.");
      });
    } else if (signal.type === "ice" && signal.payload && signal.payload.candidate) {
      var candidate = signal.payload.candidate;
      if (call.pc && call.pc.remoteDescription) {
        call.pc.addIceCandidate(candidate).catch(function () {});
      } else {
        call.pendingIce.push(candidate);
      }
    } else if (signal.type === "hangup") {
      endCall(false, call.state === "ringing-in"
        ? call.peer.name + " desligou."
        : "Chamada encerrada por " + call.peer.name + ".");
    } else if (signal.type === "reject") {
      endCall(false, call.peer.name + " não pôde atender agora.");
    }
  }

  function startSignalPolling() {
    function poll() {
      var path = "/calls/signals" + (lastSignalId === null ? "" : "?since=" + lastSignalId);
      api(path, { allow401: true }).then(function (d) {
        lastSignalId = d.last_id;
        (d.signals || []).forEach(handleSignal);
      }).catch(function () {}).then(function () {
        setTimeout(poll, call ? 1200 : 3000);
      });
    }
    poll();
    window.addEventListener("beforeunload", function () {
      if (!call) return;
      var body = JSON.stringify({
        to_username: call.peer.username,
        type: call.state === "ringing-in" ? "reject" : "hangup",
        payload: null
      });
      if (navigator.sendBeacon) {
        navigator.sendBeacon("/api/calls/signal",
          new Blob([body], { type: "application/json" }));
      }
    });
  }

  // ---------- rotas ----------

  var seq = 0;
  function route() {
    var mine = ++seq;
    var parts = window.location.hash.replace(/^#\/?/, "").split("/");
    var page = parts[0] || "home";
    if (chatTimer) { clearInterval(chatTimer); chatTimer = null; }
    var tab = { home: "home", biblia: "biblia", grupos: "grupos", grupo: "grupos", pessoas: "pessoas", mensagens: "mensagens", perfil: "perfil", u: "perfil", conta: "perfil", moderacao: "perfil", apoie: "perfil", reels: "reels", fotos: "fotos", salvos: "perfil", buscar: "pessoas", notificacoes: "home", post: "home" }[page] || "home";
    if (page === "u" && decodeURIComponent(parts[1] || "") !== me.username) tab = "pessoas";
    document.querySelectorAll(".tabs a, .top-tabs a").forEach(function (a) {
      a.classList.toggle("active", a.dataset.tab === tab);
      if (a.dataset.tab === tab) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
    });
    view = h("div", {});
    mount.replaceChildren(view);
    window.scrollTo(0, 0);

    var job;
    switch (page) {
      case "biblia": job = renderBible(); break;
      case "notificacoes": job = renderNotifications(); break;
      case "mensagens":
        job = parts[1] ? renderChat(decodeURIComponent(parts[1])) : renderConversations();
        break;
      case "post": job = renderPost(parts[1] || ""); break;
      case "grupos": job = renderGroups(); break;
      case "grupo": job = renderGroup(parts[1] || ""); break;
      case "pessoas": job = renderPeople(); break;
      case "perfil": window.location.replace("#/u/" + me.username); return;
      case "u": job = renderProfile(decodeURIComponent(parts[1] || "")); break;
      case "conta": job = renderAccount(); break;
      case "moderacao": job = renderModeration(); break;
      case "apoie": job = renderApoie(); break;
      case "reels": job = renderReels(); break;
      case "fotos": job = renderPhotos(); break;
      case "salvos": job = renderSaved(); break;
      case "buscar": job = renderSearch(); break;
      default: job = renderHome();
    }
    job.catch(function (e) {
      if (mine !== seq) return;
      view.append(h("p", { class: "empty" }, e.status === 404 ? "Não encontramos o que você procurava." : (e.message || "Algo deu errado.")),
        h("p", { style: "text-align:center" }, h("a", { class: "text-link", href: "#/" }, "Voltar ao início")));
    });
  }

  // ---------- início ----------

  document.getElementById("logout").addEventListener("click", function () {
    fetch("/api/auth/logout", { method: "POST", credentials: "same-origin" })
      .catch(function () {}).then(function () { window.location.replace("/"); });
  });

  api("/auth/me").then(function (d) {
    me = d.user;
    refreshBadges();
    setInterval(refreshBadges, 30000);
    startSignalPolling();
    window.addEventListener("hashchange", route);
    route();
  }).catch(function () { window.location.replace("/entrar.html"); });
})();
