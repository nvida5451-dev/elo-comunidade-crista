const express = require("express");
const { requireAuth, attachUser } = require("../middleware/auth");
const { wrap } = require("../lib/http");
const QRCode = require("qrcode");
const { pixPayload } = require("../lib/pix");

// Chave Pix oficial do ELO, fornecida pelo responsável para publicar
// na página de apoio. A variável APOIO_PIX_CHAVE no Render, se
// definida, tem prioridade sobre este padrão.
const DEFAULT_PIX_KEY = "d6dc01ee-3750-483a-ad39-4547f3dfba7c";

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
  const pix = (typeof process.env.APOIO_PIX_CHAVE === "string"
    && process.env.APOIO_PIX_CHAVE.trim())
    ? process.env.APOIO_PIX_CHAVE.trim().slice(0, 200)
    : DEFAULT_PIX_KEY;
  let link = typeof process.env.APOIO_LINK === "string"
    ? process.env.APOIO_LINK.trim().slice(0, 500)
    : "";
  if (link && !/^https:\/\//i.test(link)) link = "";
  let pix_qr = null;
  let pix_payload = null;
  if (pix) {
    pix_payload = pixPayload({ key: pix });
    pix_qr = await QRCode.toDataURL(pix_payload, { width: 320, margin: 2 })
      .catch(() => null);
  }
  res.json({ pix_chave: pix || null, pix_payload, pix_qr, link: link || null });
}));

module.exports = router;
