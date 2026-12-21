const express = require("express");
const { rateLimit } = require("express-rate-limit");
const pool = require("../db/pool");
const { requireAuth, attachUser } = require("../middleware/auth");
const { wrap, parseId } = require("../lib/http");
const moderation = require("../lib/moderation");

// Stories de foto/vídeo que somem em 24 horas (v0.5.0).
// Regra escolhida (documentada para o usuário na tela): só conta
// CONFIÁVEL ou administradora publica story, direto, sem fila —
// story esperando aprovação expiraria antes de ir ao ar. Quem ainda
// não é confiável recebe aviso claro de quantas aprovações faltam.
// Denúncia tira o story do ar na hora e registra para a moderação.
const router = express.Router();
router.use("/stories", requireAuth, attachUser);

const MAX_PHOTO = 5 * 1024 * 1024;
const MAX_VIDEO = 20 * 1024 * 1024;
const MIMES = ["image/jpeg", "image/png", "image/webp", "video/mp4", "video/webm"];

const uploadLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, limit: 30, standardHeaders: "draft-7", legacyHeaders: false,
  keyGenerator: (req) => `u${req.user.id}`,
  message: { error: "Você postou muitos stories seguidos. Aguarde um pouco." }
});
const reportLimiter = rateLimit({
  windowMs: 10 * 60 * 1000, limit: 20, standardHeaders: "draft-7", legacyHeaders: false,
  keyGenerator: (req) => `u${req.user.id}`,
  message: { error: "Muitas denúncias seguidas. Aguarde alguns minutos." }
});

async function cleanupExpired() {
  // Limpeza oportunista: story vencido some do banco (arquivo junto).
  await pool.query("DELETE FROM stories WHERE expires_at <= NOW()").catch(() => {});
}

// Anel de stories: agrupado por pessoa, só quem tem story no ar.
// Quem bloqueei/me bloqueou/silenciei não aparece (o meu sempre aparece).
router.get("/stories", wrap(async (req, res) => {
  await cleanupExpired();
  const result = await pool.query(
    `SELECT s.id, s.kind, s.caption, s.created_at, s.expires_at, s.author_id,
            u.name AS author_name, u.username AS author_username,
            (u.avatar_data IS NOT NULL) AS author_has_avatar,
            (s.author_id = $1) AS mine,
            EXISTS (SELECT 1 FROM story_views v WHERE v.story_id = s.id AND v.user_id = $1) AS seen
     FROM stories s JOIN users u ON u.id = s.author_id
     WHERE s.status = 'approved' AND s.expires_at > NOW()
       AND NOT EXISTS (SELECT 1 FROM blocks b
                        WHERE (b.blocker_id = $1 AND b.blocked_id = s.author_id)
                           OR (b.blocker_id = s.author_id AND b.blocked_id = $1))
       AND (s.author_id = $1 OR NOT EXISTS (
         SELECT 1 FROM mutes m WHERE m.muter_id = $1 AND m.muted_id = s.author_id))
     ORDER BY (s.author_id = $1) DESC, s.created_at ASC LIMIT 200`,
    [req.user.id]);
  const me = await moderation.getTrust(req.user.id);
  const groups = [];
  const byAuthor = new Map();
  for (const row of result.rows) {
    const key = String(row.author_id);
    if (!byAuthor.has(key)) {
      const group = {
        author_id: row.author_id, author_name: row.author_name,
        author_username: row.author_username,
        author_has_avatar: !!row.author_has_avatar, mine: !!row.mine,
        all_seen: true, stories: []
      };
      byAuthor.set(key, group);
      groups.push(group);
    }
    const group = byAuthor.get(key);
    if (!row.seen && !row.mine) group.all_seen = false;
    group.stories.push({
      id: row.id, kind: row.kind, caption: row.caption,
      created_at: row.created_at, expires_at: row.expires_at,
      mine: !!row.mine, seen: !!row.seen
    });
  }
  res.json({ groups, trust: me, can_post: !!(me && me.trusted && !me.posting_blocked) });
}));

// Postar story: corpo binário; legenda/duração na query.
router.post("/stories", uploadLimiter,
  express.raw({ type: MIMES, limit: MAX_VIDEO }),
  wrap(async (req, res) => {
    const me = await pool.query(
      `SELECT is_admin, reels_trusted, reels_approval_count, posting_blocked,
              (suspended_until IS NOT NULL AND suspended_until > NOW()) AS suspended
       FROM users WHERE id = $1`, [req.user.id]);
    const user = me.rows[0];
    if (!user) return res.status(401).json({ error: "Você precisa entrar para continuar." });
    if (user.suspended) return res.status(403).json({ error: "Sua conta está suspensa no momento." });
    if (user.posting_blocked) {
      return res.status(403).json({
        error: "Sua conta está bloqueada de postar pela moderação. Você continua podendo assistir e comentar."
      });
    }
    const trust = moderation.trustInfo(user);
    if (!trust.trusted) {
      return res.status(403).json({
        error: "Story é só para conta confiável, porque ele some em 24 horas e não espera aprovação. " +
          `Faltam ${trust.missing} post(s) aprovado(s) (texto, foto ou vídeo) para sua conta virar confiável.`
      });
    }
    const mime = String(req.get("content-type") || "").split(";")[0].trim();
    if (!MIMES.includes(mime)) {
      return res.status(400).json({ error: "Envie uma foto JPG, PNG ou WebP, ou um vídeo MP4/WebM." });
    }
    const kind = mime.startsWith("video/") ? "video" : "photo";
    const data = req.body;
    if (!Buffer.isBuffer(data) || data.length === 0) {
      return res.status(400).json({ error: "Não recebi o arquivo do story. Tente de novo." });
    }
    const max = kind === "video" ? MAX_VIDEO : MAX_PHOTO;
    if (data.length > max) {
      return res.status(413).json({
        error: kind === "video" ? "Vídeo grande demais (máximo 20 MB)." : "Foto grande demais (máximo 5 MB)."
      });
    }
    const duration = Number(req.query.duration);
    if (kind === "video" && Number.isFinite(duration) && duration > 61) {
      return res.status(400).json({ error: "O vídeo do story precisa ter no máximo 60 segundos." });
    }
    const caption = String(req.query.caption || "").trim().slice(0, 280);
    await cleanupExpired();
    const inserted = await pool.query(
      `INSERT INTO stories (author_id, kind, media_data, mime_type, size_bytes,
                            duration_seconds, caption)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING id, kind, created_at, expires_at`,
      [req.user.id, kind, data, mime, data.length,
       kind === "video" && Number.isFinite(duration) ? Math.round(duration) : null, caption]);
    res.status(201).json({ story: inserted.rows[0] });
  }));

async function visibleStory(req, id) {
  const result = await pool.query(
    `SELECT s.id, s.author_id, s.kind, s.mime_type, s.size_bytes, s.status,
            EXISTS (SELECT 1 FROM blocks b
                     WHERE (b.blocker_id = $2 AND b.blocked_id = s.author_id)
                        OR (b.blocker_id = s.author_id AND b.blocked_id = $2)) AS blocked
     FROM stories s WHERE s.id = $1 AND s.expires_at > NOW()`,
    [id, req.user.id]);
  const story = result.rows[0];
  if (!story) return null;
  const mine = String(story.author_id) === String(req.user.id);
  if (story.blocked && !mine) return null;
  if (story.status !== "approved" && !mine && !req.user.is_admin) return null;
  return { ...story, mine };
}

// Mídia do story (com Range para vídeo).
router.get("/stories/:id/media", wrap(async (req, res) => {
  const id = parseId(req.params.id);
  const story = id && await visibleStory(req, id);
  if (!story) return res.status(404).json({ error: "Story não encontrado ou já sumiu (24 horas)." });
  const total = Number(story.size_bytes);
  const range = /^bytes=(\d*)-(\d*)$/.exec(req.get("range") || "");
  res.set("Content-Type", story.mime_type);
  res.set("Accept-Ranges", "bytes");
  res.set("Cache-Control", "private, max-age=3600");
  if (range && (range[1] || range[2])) {
    let start = range[1] ? Number(range[1]) : Math.max(0, total - Number(range[2]));
    let end = range[1] && range[2] ? Math.min(Number(range[2]), total - 1) : total - 1;
    if (start > end || start >= total) {
      res.set("Content-Range", `bytes */${total}`);
      return res.status(416).end();
    }
    const chunk = await pool.query(
      "SELECT substring(media_data FROM $2 FOR $3) AS data FROM stories WHERE id = $1",
      [id, start + 1, end - start + 1]);
    res.set("Content-Range", `bytes ${start}-${end}/${total}`);
    res.set("Content-Length", String(end - start + 1));
    return res.status(206).send(chunk.rows[0].data);
  }
  const full = await pool.query("SELECT media_data FROM stories WHERE id = $1", [id]);
  res.set("Content-Length", String(total));
  return res.status(200).send(full.rows[0].media_data);
}));

router.post("/stories/:id/view", wrap(async (req, res) => {
  const id = parseId(req.params.id);
  const story = id && await visibleStory(req, id);
  if (!story) return res.status(404).json({ error: "Story não encontrado." });
  await pool.query(
    "INSERT INTO story_views (story_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING",
    [id, req.user.id]);
  res.json({ ok: true });
}));

// Apagar o próprio story (admin apaga qualquer um).
router.delete("/stories/:id", wrap(async (req, res) => {
  const id = parseId(req.params.id);
  if (!id) return res.status(404).json({ error: "Story não encontrado." });
  const found = await pool.query("SELECT author_id FROM stories WHERE id = $1", [id]);
  if (!found.rows[0]) return res.status(404).json({ error: "Story não encontrado." });
  if (String(found.rows[0].author_id) !== String(req.user.id) && !req.user.is_admin) {
    return res.status(403).json({ error: "Você só pode apagar o seu próprio story." });
  }
  await pool.query("DELETE FROM stories WHERE id = $1", [id]);
  res.json({ ok: true });
}));

// Denunciar: sai do ar na hora e fica registrado para a moderação.
router.post("/stories/:id/report", reportLimiter, wrap(async (req, res) => {
  const id = parseId(req.params.id);
  const story = id && await visibleStory(req, id);
  if (!story) return res.status(404).json({ error: "Story não encontrado." });
  if (story.mine) return res.status(400).json({ error: "Você não pode denunciar o próprio story." });
  const reason = moderation.REASONS.includes(req.body.reason) ? req.body.reason : "outro";
  const details = typeof req.body.details === "string"
    ? req.body.details.trim().slice(0, 500) : null;
  await pool.query(
    `INSERT INTO story_reports (story_id, reporter_id, reason, details)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (story_id, reporter_id) WHERE status = 'open' DO NOTHING`,
    [id, req.user.id, reason, details]);
  await pool.query("UPDATE stories SET status = 'removed' WHERE id = $1", [id]);
  res.json({ ok: true, removed: true });
}));

module.exports = router;
