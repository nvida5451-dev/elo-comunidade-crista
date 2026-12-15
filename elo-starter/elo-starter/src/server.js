require("./config/env").validateEnv();

const express = require("express");
const helmet = require("helmet");
const path = require("path");
const healthRouter = require("./routes/health");

const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.disable("x-powered-by");
app.use(helmet());
app.use(express.json({ limit: "1mb" }));
app.use(express.urlencoded({ extended: false, limit: "1mb" }));

app.use("/api/health", healthRouter);
app.use(express.static(path.join(__dirname, "..", "public")));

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
