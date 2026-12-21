require("./config/env").validateEnv();

const express = require("express");
const helmet = require("helmet");
const path = require("path");
const session = require("express-session");
const PgSession = require("connect-pg-simple")(session);
const pool = require("./db/pool");
const healthRouter = require("./routes/health");
const authRouter = require("./routes/auth");
const postsRouter = require("./routes/posts");
const groupsRouter = require("./routes/groups");
const usersRouter = require("./routes/users");
const adminRouter = require("./routes/admin");
const bibleRouter = require("./routes/bible");
const socialRouter = require("./routes/social");
const callsRouter = require("./routes/calls");
const apoioRouter = require("./routes/apoio");
const reelsRouter = require("./routes/reels");
const photosRouter = require("./routes/photos");
const feedRouter = require("./routes/feed");
const storiesRouter = require("./routes/stories");
const { requireAuthPage, requireAdminPage, sameOriginOnly } = require("./middleware/auth");

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const isProduction = process.env.NODE_ENV === "production";

// O Render fica atrás de um proxy: necessário para cookies "secure" e para limitar requisições por IP corretamente.
app.set("trust proxy", 1);
app.disable("x-powered-by");
// CSP do helmet liberando blob: nas imagens e na mídia: a foto de perfil
// é lida no aparelho (URL blob/data) antes do envio, e a videochamada usa
// fluxos de mídia locais. Sem isso o navegador bloqueia a leitura da foto.
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      imgSrc: ["'self'", "data:", "blob:"],
      mediaSrc: ["'self'", "blob:"]
    }
  }
}));
// Digital Asset Links do app Android (TWA): precisa ser público em
// /.well-known/assetlinks.json para tirar a barra de endereço do app.
// O JSON vai embutido no código (sem ler arquivo do disco), porque a
// pasta .well-known pode não acompanhar o upload. Impressão digital
// em letras maiúsculas, como o Android exige.
const ASSETLINKS = [
  {
    relation: ["delegate_permission/common.handle_all_urls"],
    target: {
      namespace: "android_app",
      package_name: "app.onrender.comunidade_crista.twa",
      sha256_cert_fingerprints: ["02:2A:1E:D9:FE:B0:E6:C9:82:6D:F9:9C:58:35:0B:77:89:A7:1A:D5:1F:14:2F:40:44:9F:91:D5:8C:02:78:C1", "BD:75:2A:BF:E3:2F:F2:E4:56:24:ED:AD:14:AB:C3:67:F8:D6:1D:46:E5:36:06:2F:0F:34:D6:8F:EE:AF:54:8F"]
    }
  },
  {
    relation: ["delegate_permission/common.handle_all_urls"],
    target: {
      namespace: "android_app",
      package_name: "com.onrender.comunidade_crista.twa",
      sha256_cert_fingerprints: ["02:2A:1E:D9:FE:B0:E6:C9:82:6D:F9:9C:58:35:0B:77:89:A7:1A:D5:1F:14:2F:40:44:9F:91:D5:8C:02:78:C1", "BD:75:2A:BF:E3:2F:F2:E4:56:24:ED:AD:14:AB:C3:67:F8:D6:1D:46:E5:36:06:2F:0F:34:D6:8F:EE:AF:54:8F"]
    }
  },
  {
    relation: ["delegate_permission/common.handle_all_urls"],
    target: {
      namespace: "android_app",
      package_name: "com.onrender.elo_comunidade_crista.twa",
      sha256_cert_fingerprints: ["02:2A:1E:D9:FE:B0:E6:C9:82:6D:F9:9C:58:35:0B:77:89:A7:1A:D5:1F:14:2F:40:44:9F:91:D5:8C:02:78:C1", "BD:75:2A:BF:E3:2F:F2:E4:56:24:ED:AD:14:AB:C3:67:F8:D6:1D:46:E5:36:06:2F:0F:34:D6:8F:EE:AF:54:8F"]
    }
  },
  {
    relation: ["delegate_permission/common.handle_all_urls"],
    target: {
      namespace: "android_app",
      package_name: "app.onrender.elo_comunidade_crista.twa",
      sha256_cert_fingerprints: ["02:2A:1E:D9:FE:B0:E6:C9:82:6D:F9:9C:58:35:0B:77:89:A7:1A:D5:1F:14:2F:40:44:9F:91:D5:8C:02:78:C1", "BD:75:2A:BF:E3:2F:F2:E4:56:24:ED:AD:14:AB:C3:67:F8:D6:1D:46:E5:36:06:2F:0F:34:D6:8F:EE:AF:54:8F"]
    }
  }
];
app.get("/.well-known/assetlinks.json", (_req, res) => {
  res.set("Cache-Control", "no-store");
  res.type("application/json").status(200).send(JSON.stringify(ASSETLINKS));
});

// Download do aplicativo Android (APK assinado, dentro do projeto).
app.get("/downloads/elo-app.apk", (_req, res) => {
  res.set("Content-Type", "application/vnd.android.package-archive");
  res.set("Content-Disposition", 'attachment; filename="elo-app.apk"');
  res.sendFile(path.join(__dirname, "..", "public", "downloads", "elo-app.apk"));
});

// A foto de perfil chega como data URL (até ~400 KB): limite maior só nessa rota.
app.use("/api/me/avatar", express.json({ limit: "600kb" }));
app.use("/api/me/cover", express.json({ limit: "1200kb" }));
app.use(express.json({ limit: "100kb" }));
app.use(express.urlencoded({ extended: false, limit: "100kb" }));

app.use(
  session({
    name: "elo.sid",
    store: new PgSession({
      pool,
      tableName: "user_sessions",
      createTableIfMissing: true
    }),
    secret: process.env.SESSION_SECRET || "somente-para-desenvolvimento-local-nao-use-em-producao",
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      secure: isProduction,
      sameSite: "lax",
      maxAge: 30 * 24 * 60 * 60 * 1000
    }
  })
);

app.use("/api", sameOriginOnly);
app.use("/api/health", healthRouter);
app.use("/api/auth", authRouter);
app.use("/api", postsRouter);
app.use("/api", groupsRouter);
app.use("/api", usersRouter);
app.use("/api", adminRouter);
app.use("/api", bibleRouter);
app.use("/api", socialRouter);
app.use("/api", callsRouter);
app.use("/api", apoioRouter);
app.use("/api", reelsRouter);
app.use("/api", photosRouter);
app.use("/api", feedRouter);
app.use("/api", storiesRouter);

// Página só para quem está logado (fica fora de /public de propósito).
app.get("/comunidade", requireAuthPage, (_req, res) => {
  res.set("Cache-Control", "no-store");
  res.sendFile(path.join(__dirname, "..", "views", "comunidade.html"));
});

// Painel de moderação (só administradores).
app.get("/admin", requireAdminPage, (_req, res) => {
  res.set("Cache-Control", "no-store");
  res.sendFile(path.join(__dirname, "..", "views", "admin.html"));
});

app.use(express.static(path.join(__dirname, "..", "public"), {
  setHeaders(res, filePath) {
    if (filePath.endsWith("sw.js")) {
      // Service worker sempre fresco, para atualizações chegarem rápido.
      res.set("Cache-Control", "no-cache");
      res.set("Service-Worker-Allowed", "/");
    }
    if (filePath.endsWith("manifest.json")) {
      res.set("Content-Type", "application/manifest+json; charset=utf-8");
    }
  }
}));

app.use((req, res) => {
  if (req.path.startsWith("/api/")) {
    return res.status(404).json({ error: "Rota não encontrada." });
  }
  return res.status(404).sendFile(path.join(__dirname, "..", "public", "404.html"));
});

app.use((error, _req, res, _next) => {
  if (error && error.type === "entity.too.large") {
    return res.status(413).json({ error: "Arquivo grande demais. O limite é 20 MB por vídeo e 5 MB por foto. Tente um arquivo menor." });
  }
  console.error("Erro não tratado na requisição:", error);
  res.status(500).json({ error: "Ocorreu um erro interno." });
});

app.listen(PORT, () => {
  console.log(`ELO disponível na porta ${PORT}`);
});
