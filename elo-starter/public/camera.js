// Câmera dentro do ELO (v0.5.3): tirar foto e gravar vídeo sem sair
// do app, usando getUserMedia + MediaRecorder. O arquivo capturado é
// entregue ao fluxo de publicação existente como se viesse da galeria.
//
// - Prévia ao vivo, virar câmera (frontal/traseira), capturar/gravar.
// - Depois da captura: prévia com "Tirar/Gravar de novo" e "Usar essa".
// - Vídeo com contador, aviso nos últimos 10 segundos e parada
//   automática no limite (60s nos Reels e no story).
// - Permissão recusada ou câmera indisponível: mensagem simples, com
//   caminho para a galeria — nunca tela travada nem botão morto.
// - Sem getUserMedia/MediaRecorder: cai para o seletor nativo do
//   celular com capture (abre a câmera do aparelho) ou para a galeria.
// - Ao fechar/cancelar, para todas as tracks (a luz da câmera apaga).
(function (global) {
  "use strict";

  var MIME_CANDIDATES = [
    "video/mp4;codecs=avc1,mp4a.40.2",
    "video/mp4",
    "video/webm;codecs=vp9,opus",
    "video/webm;codecs=vp8,opus",
    "video/webm"
  ];

  function hasCameraApi() {
    return !!(global.navigator && navigator.mediaDevices &&
      typeof navigator.mediaDevices.getUserMedia === "function");
  }
  function canRecord() {
    return typeof global.MediaRecorder === "function";
  }
  function pickMime() {
    if (!canRecord()) return "";
    for (var i = 0; i < MIME_CANDIDATES.length; i++) {
      try {
        if (MediaRecorder.isTypeSupported(MIME_CANDIDATES[i])) return MIME_CANDIDATES[i];
      } catch (e) { /* segue para o próximo */ }
    }
    return "";
  }
  function fmtTime(totalSeconds) {
    var s = Math.max(0, Math.floor(totalSeconds));
    var m = Math.floor(s / 60);
    var r = s % 60;
    return m + ":" + (r < 10 ? "0" : "") + r;
  }

  // opts: { kind: "photo"|"video", maxSeconds, facing, title,
  //         onFile(file, {duration}), onGallery() }
  function open(opts) {
    opts = opts || {};
    var kind = opts.kind === "video" ? "video" : "photo";
    var maxSeconds = opts.maxSeconds > 0 ? opts.maxSeconds : 60;
    var facing = opts.facing === "user" ? "user" : "environment";
    var stream = null;
    var recorder = null;
    var chunks = [];
    var timer = null;
    var startedAt = 0;
    var discard = false;
    var reviewUrl = null;
    var closed = false;

    var overlay = document.createElement("div");
    overlay.className = "camera-overlay";
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-label", opts.title ||
      (kind === "video" ? "Gravar vídeo" : "Tirar foto"));
    var stage = document.createElement("div");
    stage.className = "camera-stage";
    var status = document.createElement("p");
    status.className = "camera-status";
    status.setAttribute("role", "status");
    var controls = document.createElement("div");
    controls.className = "camera-controls";
    overlay.appendChild(stage);
    overlay.appendChild(status);
    overlay.appendChild(controls);
    // Se houver um <dialog> modal aberto (ex.: novo story), a câmera
    // precisa morar dentro dele: diálogo modal fica na camada superior
    // do navegador e cobriria um overlay comum no body.
    var host = document.querySelector("dialog[open]") || document.body;
    host.appendChild(overlay);

    function btn(label, cls, onclick) {
      var b = document.createElement("button");
      b.type = "button";
      b.className = "btn camera-btn" + (cls ? " " + cls : "");
      b.textContent = label;
      b.addEventListener("click", onclick);
      return b;
    }
    function setControls(list) {
      while (controls.firstChild) controls.removeChild(controls.firstChild);
      list.forEach(function (b) { controls.appendChild(b); });
    }
    function setStage(el) {
      while (stage.firstChild) stage.removeChild(stage.firstChild);
      if (el) stage.appendChild(el);
    }
    function stopTracks() {
      if (stream) {
        stream.getTracks().forEach(function (t) { try { t.stop(); } catch (e) {} });
        stream = null;
      }
    }
    function stopTimer() {
      if (timer) { clearInterval(timer); timer = null; }
    }
    function close() {
      if (closed) return;
      closed = true;
      discard = true;
      stopTimer();
      if (recorder && recorder.state !== "inactive") {
        try { recorder.stop(); } catch (e) {}
      }
      recorder = null;
      stopTracks();
      if (reviewUrl) { try { URL.revokeObjectURL(reviewUrl); } catch (e) {} reviewUrl = null; }
      document.removeEventListener("keydown", onKey);
      if (overlay.parentNode) overlay.parentNode.removeChild(overlay);
    }
    function onKey(e) {
      if (e.key === "Escape") close();
    }
    document.addEventListener("keydown", onKey);

    function galleryButton() {
      if (typeof opts.onGallery !== "function") return null;
      return btn("🖼️ Escolher da galeria", "ghost", function () {
        close();
        opts.onGallery();
      });
    }

    // Mensagem simples (permissão recusada, sem câmera etc.) sempre com
    // saída: tentar de novo, galeria ou cancelar.
    function showMessage(text, canRetry) {
      stopTimer();
      stopTracks();
      setStage(null);
      status.textContent = text;
      status.className = "camera-status camera-message";
      var list = [];
      if (canRetry) list.push(btn("Tentar de novo", "", function () { start(); }));
      var g = galleryButton();
      if (g) list.push(g);
      list.push(btn("Cancelar", "ghost", close));
      setControls(list);
    }

    // Sem getUserMedia/MediaRecorder: seletor nativo do celular com
    // capture (abre a câmera do aparelho). A prévia de revisão é a
    // mesma, com tirar de novo / usar essa.
    function fallbackNative() {
      status.className = "camera-status camera-message";
      status.textContent = kind === "video"
        ? "Este navegador não grava vídeo aqui dentro. Toque em \"Gravar com a câmera do celular\" ou escolha um vídeo da galeria."
        : "Este navegador não abre a câmera aqui dentro. Toque em \"Tirar com a câmera do celular\" ou escolha uma foto da galeria.";
      setStage(null);
      var input = document.createElement("input");
      input.type = "file";
      input.accept = kind === "video" ? "video/mp4,video/webm,video/*" : "image/*";
      input.setAttribute("capture", facing);
      input.hidden = true;
      input.setAttribute("aria-label", kind === "video" ? "Gravar vídeo" : "Tirar foto");
      overlay.appendChild(input);
      input.addEventListener("change", function () {
        var f = input.files && input.files[0];
        if (f) review(f, null);
      });
      var list = [btn(kind === "video" ? "🎥 Gravar com a câmera do celular" : "📷 Tirar com a câmera do celular", "",
        function () { input.click(); })];
      var g = galleryButton();
      if (g) list.push(g);
      list.push(btn("Cancelar", "ghost", close));
      setControls(list);
    }

    function review(file, duration) {
      stopTimer();
      stopTracks();
      if (reviewUrl) { try { URL.revokeObjectURL(reviewUrl); } catch (e) {} }
      reviewUrl = URL.createObjectURL(file);
      status.className = "camera-status";
      status.textContent = kind === "video"
        ? "Veja como ficou" + (duration ? " (" + fmtTime(duration) + ")" : "") + ". Quer usar esse vídeo?"
        : "Veja como ficou. Quer usar essa foto?";
      var media;
      if (kind === "video") {
        media = document.createElement("video");
        media.className = "camera-media";
        media.src = reviewUrl;
        media.controls = true;
        media.playsInline = true;
        media.setAttribute("playsinline", "");
      } else {
        media = document.createElement("img");
        media.className = "camera-media";
        media.src = reviewUrl;
        media.alt = "Prévia da foto tirada";
      }
      setStage(media);
      setControls([
        btn(kind === "video" ? "🎥 Gravar de novo" : "📷 Tirar de novo", "ghost", function () { start(); }),
        btn(kind === "video" ? "Usar esse vídeo" : "Usar essa foto", "", function () {
          var f = file;
          var d = duration;
          close();
          if (typeof opts.onFile === "function") opts.onFile(f, { duration: d || null });
        }),
        btn("Cancelar", "ghost", close)
      ]);
    }

    function capturePhoto(video) {
      var w = video.videoWidth || 1280;
      var hgt = video.videoHeight || 720;
      var canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = hgt;
      var ctx = canvas.getContext("2d");
      if (facing === "user") {
        // Espelha a foto frontal para ficar igual à prévia.
        ctx.translate(w, 0);
        ctx.scale(-1, 1);
      }
      ctx.drawImage(video, 0, 0, w, hgt);
      canvas.toBlob(function (blob) {
        if (!blob) {
          showMessage("Não consegui tirar a foto. Tente de novo ou escolha da galeria.", true);
          return;
        }
        review(new File([blob], "foto-elo.jpg", { type: "image/jpeg" }), null);
      }, "image/jpeg", 0.9);
    }

    function startRecording(video, mainBtn, flipBtn, counter) {
      var mime = pickMime();
      var recOpts = { videoBitsPerSecond: 2000000, audioBitsPerSecond: 128000 };
      if (mime) recOpts.mimeType = mime;
      try {
        recorder = new MediaRecorder(stream, recOpts);
      } catch (e) {
        showMessage("Este aparelho não conseguiu gravar aqui dentro. Escolha um vídeo da galeria.", false);
        return;
      }
      chunks = [];
      discard = false;
      recorder.ondataavailable = function (e) {
        if (e.data && e.data.size) chunks.push(e.data);
      };
      recorder.onstop = function () {
        stopTimer();
        var duration = Math.min(maxSeconds, (Date.now() - startedAt) / 1000);
        var type = (recorder && recorder.mimeType) || mime || "video/webm";
        var baseType = String(type).split(";")[0].trim();
        if (baseType !== "video/mp4" && baseType !== "video/webm") baseType = "video/webm";
        var blob = new Blob(chunks, { type: baseType });
        recorder = null;
        if (discard || closed) return;
        if (!blob.size) {
          showMessage("A gravação ficou vazia. Tente de novo ou escolha da galeria.", true);
          return;
        }
        var ext = baseType === "video/mp4" ? "mp4" : "webm";
        review(new File([blob], "video-elo." + ext, { type: baseType }),
          Math.max(1, Math.round(duration)));
      };
      recorder.onerror = function () {
        stopTimer();
        showMessage("A gravação falhou neste aparelho. Escolha um vídeo da galeria.", false);
      };
      startedAt = Date.now();
      recorder.start(250);
      mainBtn.textContent = "⏹️ Parar";
      flipBtn.disabled = true;
      counter.hidden = false;
      status.className = "camera-status";
      status.textContent = "Gravando… toque em Parar quando terminar.";
      function tick() {
        var elapsed = (Date.now() - startedAt) / 1000;
        var left = Math.max(0, maxSeconds - elapsed);
        counter.textContent = "🔴 " + fmtTime(elapsed) + " / " + fmtTime(maxSeconds);
        if (left <= 10) {
          counter.classList.add("camera-counter-warn");
          status.textContent = "⏰ Faltam " + Math.ceil(left) + " segundos — a gravação para sozinha no limite.";
        }
        if (elapsed >= maxSeconds) stopRecording();
      }
      tick();
      timer = setInterval(tick, 200);
    }
    function stopRecording() {
      stopTimer();
      if (recorder && recorder.state !== "inactive") {
        try { recorder.stop(); } catch (e) {}
      }
    }

    function showLive() {
      var video = document.createElement("video");
      video.className = "camera-media" + (facing === "user" ? " camera-mirror" : "");
      video.autoplay = true;
      video.muted = true;
      video.playsInline = true;
      video.setAttribute("playsinline", "");
      video.srcObject = stream;
      if (video.play) video.play().catch(function () {});
      var counter = document.createElement("div");
      counter.className = "camera-counter";
      counter.hidden = true;
      var wrap = document.createElement("div");
      wrap.className = "camera-live";
      wrap.appendChild(video);
      wrap.appendChild(counter);
      setStage(wrap);
      status.className = "camera-status";
      status.textContent = kind === "video"
        ? "Aponte a câmera e toque em Gravar (máximo " + maxSeconds + " segundos)."
        : "Aponte a câmera e toque em Tirar foto.";
      var mainBtn = btn(kind === "video" ? "🔴 Gravar" : "📷 Tirar foto", "camera-main", function () {
        if (kind === "photo") capturePhoto(video);
        else if (recorder && recorder.state === "recording") stopRecording();
        else startRecording(video, mainBtn, flipBtn, counter);
      });
      var flipBtn = btn("🔄 Virar câmera", "ghost", function () {
        facing = facing === "user" ? "environment" : "user";
        start();
      });
      setControls([btn("Cancelar", "ghost", close), mainBtn, flipBtn]);
    }

    function start() {
      if (closed) return;
      stopTimer();
      stopTracks();
      if (!hasCameraApi() || (kind === "video" && !canRecord())) {
        fallbackNative();
        return;
      }
      status.className = "camera-status";
      status.textContent = "Abrindo a câmera… se o celular pedir permissão, toque em Permitir.";
      setStage(null);
      setControls([btn("Cancelar", "ghost", close)]);
      var constraints = {
        video: {
          facingMode: { ideal: facing },
          width: { ideal: 1280 },
          height: { ideal: 720 }
        },
        audio: kind === "video"
      };
      navigator.mediaDevices.getUserMedia(constraints).then(function (s) {
        if (closed) {
          s.getTracks().forEach(function (t) { try { t.stop(); } catch (e) {} });
          return;
        }
        stream = s;
        showLive();
      }).catch(function (err) {
        if (closed) return;
        var name = err && err.name;
        if (name === "NotAllowedError" || name === "SecurityError") {
          showMessage(
            "A permissão da câmera foi recusada, então o ELO não consegue abrir a câmera. " +
            "Para liberar: toque no cadeado/ícone ao lado do endereço do site (ou nas configurações do app) " +
            "e permita a Câmera. Enquanto isso, você pode escolher da galeria normalmente. 🖼️", true);
        } else if (name === "NotFoundError" || name === "OverconstrainedError" || name === "NotReadableError") {
          showMessage(
            "Não encontrei uma câmera disponível neste aparelho (ou ela está em uso por outro app). " +
            "Feche o outro app e tente de novo, ou escolha da galeria. 🖼️", true);
        } else {
          showMessage(
            "Não consegui abrir a câmera aqui dentro. Tente de novo ou escolha da galeria. 🖼️", true);
        }
      });
    }

    start();
    return { close: close };
  }

  var api = { open: open, hasCameraApi: hasCameraApi, canRecord: canRecord, pickMime: pickMime };
  global.EloCamera = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
