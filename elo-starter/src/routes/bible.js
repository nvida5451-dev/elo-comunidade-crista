const express = require("express");
const { rateLimit } = require("express-rate-limit");
const { requireAuth, attachUser } = require("../middleware/auth");
const { wrap } = require("../lib/http");

const router = express.Router();
router.use("/bible", requireAuth, attachUser);

// O texto bíblico vem da bible-api.com (traduções de domínio público ou
// licença livre), buscado pelo servidor e guardado em cache. Assim o
// navegador da pessoa não fala com terceiros e não estouramos o limite
// do serviço (15 pedidos/30s por IP) com cada leitura repetida.
const TRANSLATIONS = {
  arc1911: "Almeida Revista e Corrigida (1911)",
  blivre: "Bíblia Livre (2018)",
  onbv: "Open Nova Bíblia Viva (2007)"
};

// Livro -> número de capítulos (cânon protestante, 66 livros).
const BOOKS = {
  GEN: 50, EXO: 40, LEV: 27, NUM: 36, DEU: 34, JOS: 24, JDG: 21, RUT: 4,
  "1SA": 31, "2SA": 24, "1KI": 22, "2KI": 25, "1CH": 29, "2CH": 36,
  EZR: 10, NEH: 13, EST: 10, JOB: 42, PSA: 150, PRO: 31, ECC: 12, SNG: 8,
  ISA: 66, JER: 52, LAM: 5, EZK: 48, DAN: 12, HOS: 14, JOL: 3, AMO: 9,
  OBA: 1, JON: 4, MIC: 7, NAM: 3, HAB: 3, ZEP: 3, HAG: 2, ZEC: 14, MAL: 4,
  MAT: 28, MRK: 16, LUK: 24, JHN: 21, ACT: 28, ROM: 16, "1CO": 16,
  "2CO": 13, GAL: 6, EPH: 6, PHP: 4, COL: 4, "1TH": 5, "2TH": 3,
  "1TI": 6, "2TI": 4, TIT: 3, PHM: 1, HEB: 13, JAS: 5, "1PE": 5,
  "2PE": 3, "1JN": 5, "2JN": 1, "3JN": 1, JUD: 1, REV: 22
};

const limiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  limit: 120,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  keyGenerator: (req) => `u${req.user.id}`,
  message: { error: "Muitas leituras em pouco tempo. Aguarde um pouco." }
});

const cache = new Map(); // chave -> { at, data }
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const CACHE_MAX = 300;

router.get("/bible/:translation/:book/:chapter", limiter, wrap(async (req, res) => {
  const translation = String(req.params.translation).toLowerCase();
  const book = String(req.params.book).toUpperCase();
  const chapter = Number(req.params.chapter);

  if (!TRANSLATIONS[translation]) return res.status(400).json({ error: "Tradução inválida." });
  if (!BOOKS[book]) return res.status(400).json({ error: "Livro inválido." });
  if (!Number.isInteger(chapter) || chapter < 1 || chapter > BOOKS[book]) {
    return res.status(400).json({ error: "Capítulo inválido para este livro." });
  }

  const key = `${translation}/${book}/${chapter}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) return res.json(hit.data);

  let upstream;
  try {
    upstream = await fetch(`https://bible-api.com/data/${translation}/${book}/${chapter}`, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(8000)
    });
  } catch {
    return res.status(502).json({ error: "Não conseguimos buscar o texto agora. Tente de novo em instantes." });
  }
  if (!upstream.ok) {
    return res.status(502).json({ error: "Não conseguimos buscar o texto agora. Tente de novo em instantes." });
  }

  const raw = await upstream.json().catch(() => null);
  if (!raw || !Array.isArray(raw.verses) || !raw.verses.length) {
    return res.status(502).json({ error: "O texto deste capítulo não veio como esperado. Tente outro capítulo." });
  }

  const data = {
    translation,
    translation_name: (raw.translation && raw.translation.name) || TRANSLATIONS[translation],
    book,
    chapter,
    verses: raw.verses.map((v) => ({
      verse: v.verse,
      text: String(v.text || "").replace(/\s+/g, " ").trim()
    }))
  };

  if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value);
  cache.set(key, { at: Date.now(), data });
  return res.json(data);
}));

module.exports = router;
