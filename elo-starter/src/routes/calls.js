const express = require("express");
const { rateLimit } = require("express-rate-limit");
const pool = require("../db/pool");
const { requireAuth, attachUser } = require("../middleware/auth");
const { wrap } = require("../lib/http");

// Videochamada 1:1 (WebRTC). O vídeo/áudio vai direto entre os
// aparelhos; o servidor só repassa os recados de conexão (sinalização)
// guardados por até 2 minutos na tabela call_signals.
// Mesma regra das mensagens: só entre quem se segue MUTUAMENTE,
// nunca com bloqueio, e conta suspensa não recebe chamada.

const router = express.Router();
router.use("/calls", requireAuth, attachUser);

const USERNAME_RE = /^[a-z0-9_]{3,30}$/;
const TYPES = ["offer", "answer", "ice", "hangup", "reject"];

// ICE gera vários recados por chamada; o limite é folgado, mas barra abuso.
const signalLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  limit: 600,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  keyGenerator: (req) => `u${req.user.id}`,
  message: { error: "Muitos sinais de chamada. Aguarde alguns minutos." }
});

async function cleanupOldSignals() {
  await pool.query("DELETE FROM call_signals WHERE created_at < NOW() - INTERVAL '2 minutes'");
}

router.post("/calls/signal", signalLimiter, wrap(async (req, res) => {
  const toUsername = typeof req.body.to_username === "string"
    ? req.body.to_username.toLowerCase() : "";
  const type = req.body.type;
  if (!USERNAME_RE.test(toUsername) || !TYPES.includes(type)) {
    return res.status(400).json({ error: "Sinal de chamada inválido." });
  }
  const payload = req.body.payload === undefined ? null : req.body.payload;
  if (payload !== null && JSON.stringify(payload).length > 20000) {
    return res.status(400).json({ error: "Sinal de chamada grande demais." });
  }

  const target = await pool.query(
    `SELECT id, (suspended_until IS NOT NULL AND suspended_until > NOW()) AS suspended
     FROM users WHERE username = $1`,
    [toUsername]
  );
  const other = target.rows[0];
  if (!other || String(other.id) === String(req.user.id)) {
    return res.status(404).json({ error: "Pessoa não encontrada." });
  }
  if (other.suspended) {
    return res.status(403).json({ error: "Esta conta está suspensa no momento." });
  }

  const rel = await pool.query(
    `SELECT
       EXISTS (SELECT 1 FROM follows WHERE follower_id = $1 AND followed_id = $2) AS i_follow,
       EXISTS (SELECT 1 FROM follows WHERE follower_id = $2 AND followed_id = $1) AS follows_me,
       EXISTS (SELECT 1 FROM blocks WHERE blocker_id = $1 AND blocked_id = $2) AS i_blocked,
       EXISTS (SELECT 1 FROM blocks WHERE blocker_id = $2 AND blocked_id = $1) AS blocked_me`,
    [req.user.id, other.id]
  );
  const r = rel.rows[0];
  if (r.i_blocked || r.blocked_me) {
    return res.status(403).json({ error: "Não é possível ligar para esta pessoa." });
  }
  if (!r.i_follow || !r.follows_me) {
    return res.status(403).json({
      error: "Para videochamada, vocês precisam se seguir mutuamente."
    });
  }

  await cleanupOldSignals();
  const inserted = await pool.query(
    `INSERT INTO call_signals (from_id, to_id, type, payload)
     VALUES ($1, $2, $3, $4::jsonb) RETURNING id`,
    [req.user.id, other.id, type, payload === null ? null : JSON.stringify(payload)]
  );
  res.status(201).json({ ok: true, id: inserted.rows[0].id });
}));

// Sinais recebidos depois do id informado. Na primeira busca (sem
// "since"), devolve só o último id, para não tocar chamada antiga
// ao abrir o site.
router.get("/calls/signals", wrap(async (req, res) => {
  await cleanupOldSignals();
  const sinceRaw = req.query.since;
  if (sinceRaw === undefined || sinceRaw === "") {
    const last = await pool.query(
      "SELECT COALESCE(MAX(id), 0)::bigint AS last_id FROM call_signals WHERE to_id = $1",
      [req.user.id]
    );
    return res.json({ signals: [], last_id: Number(last.rows[0].last_id) });
  }
  const since = Number(sinceRaw);
  if (!Number.isSafeInteger(since) || since < 0) {
    return res.status(400).json({ error: "Parâmetro inválido." });
  }
  const result = await pool.query(
    `SELECT s.id, s.type, s.payload, s.created_at,
            u.name AS from_name, u.username AS from_username,
            (u.avatar_data IS NOT NULL) AS from_has_avatar
     FROM call_signals s JOIN users u ON u.id = s.from_id
     WHERE s.to_id = $1 AND s.id > $2
       AND s.created_at > NOW() - INTERVAL '2 minutes'
       AND NOT EXISTS (SELECT 1 FROM blocks b
                        WHERE (b.blocker_id = $1 AND b.blocked_id = s.from_id)
                           OR (b.blocker_id = s.from_id AND b.blocked_id = $1))
     ORDER BY s.id ASC LIMIT 100`,
    [req.user.id, since]
  );
  const lastId = result.rows.length
    ? Number(result.rows[result.rows.length - 1].id)
    : since;
  res.json({ signals: result.rows, last_id: lastId });
}));

module.exports = router;
