const express = require("express");
const { requireAuth, attachUser } = require("../middleware/auth");
const { wrap } = require("../lib/http");

// Apoio voluntário ao ELO. Nada de pagamento dentro do app: a página
// só mostra a chave Pix e/ou o link externo configurados pelo
// responsável nas variáveis de ambiente do servidor (Render):
//   APOIO_PIX_CHAVE  chave Pix que recebe as contribuições
//   APOIO_LINK       link externo opcional (https)
// Sem configuração, devolve vazio e a página avisa que o apoio
// ainda está sendo preparado — nunca uma chave inventada.
const router = express.Router();
router.use("/apoio", requireAuth, attachUser);

router.get("/apoio", wrap(async (_req, res) => {
  const pix = typeof process.env.APOIO_PIX_CHAVE === "string"
    ? process.env.APOIO_PIX_CHAVE.trim().slice(0, 200)
    : "";
  let link = typeof process.env.APOIO_LINK === "string"
    ? process.env.APOIO_LINK.trim().slice(0, 500)
    : "";
  if (link && !/^https:\/\//i.test(link)) link = "";
  res.json({ pix_chave: pix || null, link: link || null });
}));

module.exports = router;
