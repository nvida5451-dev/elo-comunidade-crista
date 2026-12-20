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
// A foto de perfil chega como data URL (até ~400 KB): limite maior só nessa rota.
app.use("/api/me/avatar", express.json({ limit: "600kb" }));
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

// Digital Asset Links do app Android (TWA): precisa ser público em
// /.well-known/assetlinks.json. Rota explícita porque o express.static
// ignora pastas começadas com ponto por padrão.
app.get("/.well-known/assetlinks.json", (_req, res) => {
  res.set("Content-Type", "application/json; charset=utf-8");
  res.set("Cache-Control", "public, max-age=3600");
  res.sendFile(path.join(__dirname, "..", "public", ".well-known", "assetlinks.json"));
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
  console.error("Erro não tratado na requisição:", error);
  res.status(500).json({ error: "Ocorreu um erro interno." });
});

app.listen(PORT, () => {
  console.log(`ELO disponível na porta ${PORT}`);
});
